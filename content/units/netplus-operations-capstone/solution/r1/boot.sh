#!/bin/sh
# r1 - SITE A edge router (SOLUTION).
#
# Addressing as shipped, plus the four things this router was missing: a
# tunnel, routes into it, an SNMP agent, and an SSH server that answers on
# exactly one interface.
#
# PID 1 NOTE. Three services run here and only one can be the foreground
# process. busybox syslogd and sshd both daemonize, so they are started and
# left; snmpd is `exec`ed last in the foreground. snmpd is the one that gets
# to be PID 1 deliberately: `snmpd -f -Lo -c ...` is the only service form in
# this lab with precedent in this repo (content/units/snmp-observe-a-walk),
# so an unverified daemon failing to start cannot take the whole node down
# with it, and snmpd's log ends up in `docker logs`.

apk add --no-cache iproute2 iputils net-snmp net-snmp-tools openssh curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 192.168.10.1/24 dev eth1
ip addr add 203.0.113.1/24 dev eth2
ip addr add 198.51.100.1/24 dev eth3

ip route del default 2>/dev/null || true

# ---------------------------------------------------------------- tunnel ---
# GRE between the two transport addresses. `local` and `remote` are the outer
# header: this is how the far router recognises our packets as tunnel traffic
# and how we recognise its. ttl 255 stops the outer header expiring on a long
# path; it has nothing to do with the inner packet's TTL.
#
# This needs NO package. It DOES need the host kernel's ip_gre module, which
# is the single biggest risk in this lab: see item 1 of the TO-CONFIRM block
# in topology.clab.yml. If this line fails, nothing below it can work.
ip link add gre1 type gre local 203.0.113.1 remote 203.0.113.2 ttl 255 \
  || echo "FATAL-ISH: could not create gre1. Is ip_gre loaded on the HOST?"

# The tunnel needs addresses of its own, on a subnet that belongs to neither
# site. A /30 is the conventional size for a point to point link: two usable
# addresses, which is exactly two more than a tunnel needs.
ip addr add 10.255.255.1/30 dev gre1
ip link set gre1 up

# And now the half that people forget. The tunnel being up means the two
# routers can talk to each other. It says nothing about the sites behind
# them. These routes are what make site traffic enter the tunnel at all.
ip route add 192.168.20.0/24 via 10.255.255.2
ip route add 192.168.21.0/24 via 10.255.255.2

# ------------------------------------------------------------------ snmp ---
# Written from here rather than bind-mounted, so that the whole answer for
# this node lives in one file. Lifted from the agent config proven in
# content/units/snmp-observe-a-walk: a single read-only community and
# human-readable system-group values, nothing else.
#
# Note what "rocommunity nnops" actually is: a password, sent in clear text,
# in every single poll. SNMPv2c has no better answer. v3 does, and the SNMP
# path covers it; v2c is here because it is what Network+ asks about and what
# the estate you inherit will be running.
mkdir -p /etc/snmp
cat > /etc/snmp/snmpd.conf <<'EOF'
rocommunity nnops

sysName     siteA-edge
sysLocation Site A edge
sysContact  noc@networkninja.example
EOF

# ------------------------------------------------------------------ sshd ---
# Host keys first: sshd will not start without them and the message is easy
# to miss at boot. TO-CONFIRM: `ssh-keygen -A` on alpine:3.22's openssh.
ssh-keygen -A 2>/dev/null || echo "WARN: ssh-keygen -A failed; sshd will not start"

# The config is WRITTEN WHOLE rather than appended to, and that is deliberate.
# sshd_config takes the FIRST occurrence of a keyword and ignores every later
# one, so appending "ListenAddress ..." underneath a packaged file that
# already sets it does nothing at all, silently. Overwriting removes the
# question.
#
# ListenAddress is the entire access-control mechanism in this lab. r1 owns
# three addresses; exactly one of them is a management interface. 203.0.113.1
# faces a network we do not trust and 198.51.100.1 faces a host we actively
# expect to attack us, so the daemon is never told about either.
cat > /etc/ssh/sshd_config <<'EOF'
ListenAddress 192.168.10.1
Port 22

PermitRootLogin prohibit-password
PasswordAuthentication no
ChallengeResponseAuthentication no
AuthorizedKeysFile .ssh/authorized_keys
EOF

# Somewhere for the jump host's public key to be installed. The key itself is
# not written here: it is generated fresh on the jump host at every deploy, so
# a key pasted into this file would be stale the next time you redeploy. Copy
# it in by hand, which is what the lab asks you to do:
#   docker exec clab-netplus-operations-capstone-jump cat /root/.ssh/id_ed25519.pub
#   docker exec -i clab-netplus-operations-capstone-r1 \
#     sh -c 'cat >> /root/.ssh/authorized_keys'
mkdir -p /root/.ssh
chmod 700 /root/.ssh
touch /root/.ssh/authorized_keys
chmod 600 /root/.ssh/authorized_keys

# sshd daemonizes by default, so this returns. It is started AFTER the tunnel
# and the addressing on purpose: a daemon told to bind an address that does
# not exist yet fails at startup, and if you ever add the tunnel address to
# ListenAddress, this ordering is what makes it work.
/usr/sbin/sshd || echo "WARN: sshd would not start; objectives 5 and 6 cannot be read"

# --------------------------------------------------------------- logging ---
# busybox syslogd forwarding everything to the collector in Site B. No
# package needed, and it daemonizes, so it returns. Note that these messages
# cross the tunnel: until the tunnel works, this succeeds and delivers
# nothing, which is syslog over UDP being exactly as quiet as it always is.
syslogd -R 192.168.20.10:514 \
  || echo "WARN: busybox syslogd would not start; remote logging from r1 is off"

# The foreground service, and therefore PID 1. -f = foreground, -Lo = log to
# stdout, -c = config path. This exact invocation is the one proven in
# content/units/snmp-observe-a-walk.
exec snmpd -f -Lo -c /etc/snmp/snmpd.conf
