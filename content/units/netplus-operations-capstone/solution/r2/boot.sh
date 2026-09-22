#!/bin/sh
# r2 - SITE B edge router (SOLUTION).
#
# The mirror image of r1, and reading the two side by side is the fastest way
# to see what a tunnel actually is: every value that describes a direction is
# swapped, and everything else is identical.
#
# PID 1 NOTE: same as r1. syslogd and sshd daemonize; snmpd is `exec`ed last
# and is therefore PID 1, because it is the one service form in this lab with
# precedent in this repo.

apk add --no-cache iproute2 iputils net-snmp net-snmp-tools openssh curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 203.0.113.2/24 dev eth1
ip addr add 192.168.20.1/24 dev eth2
ip addr add 192.168.21.1/24 dev eth3

ip route del default 2>/dev/null || true

# ---------------------------------------------------------------- tunnel ---
# Same tunnel, seen from the other end: local and remote are swapped, and so
# is the /30 address. A GRE tunnel is not negotiated, so there is nothing
# here that checks the far end agrees with you. Get one of these values wrong
# and the interface still comes up, cheerfully, carrying nothing.
ip link add gre1 type gre local 203.0.113.2 remote 203.0.113.1 ttl 255 \
  || echo "FATAL-ISH: could not create gre1. Is ip_gre loaded on the HOST?"

ip addr add 10.255.255.2/30 dev gre1
ip link set gre1 up

# The return half. r1 knows how to reach Site B; without this line, Site B
# has no idea how to answer, and the symptom on h1 is a ping that leaves and
# never comes back, which looks identical to a tunnel that never came up.
ip route add 192.168.10.0/24 via 10.255.255.1

# ------------------------------------------------------------------ snmp ---
mkdir -p /etc/snmp
cat > /etc/snmp/snmpd.conf <<'EOF'
rocommunity nnops

sysName     siteB-edge
sysLocation Site B edge
sysContact  noc@networkninja.example
EOF

# ------------------------------------------------------------------ sshd ---
ssh-keygen -A 2>/dev/null || echo "WARN: ssh-keygen -A failed; sshd will not start"

# TWO ListenAddress lines here, because r2 has two management-facing
# interfaces: the collector's segment and the jump host's segment. The third
# address, 203.0.113.2, faces the untrusted middle and is never named, which
# is what makes the probe from `outside` refuse rather than answer.
#
# Written whole rather than appended: sshd_config honours the FIRST
# occurrence of a keyword, so appending to a packaged file that already sets
# one changes nothing and tells you nothing.
cat > /etc/ssh/sshd_config <<'EOF'
ListenAddress 192.168.20.1
ListenAddress 192.168.21.1
Port 22

PermitRootLogin prohibit-password
PasswordAuthentication no
ChallengeResponseAuthentication no
AuthorizedKeysFile .ssh/authorized_keys
EOF

mkdir -p /root/.ssh
chmod 700 /root/.ssh
touch /root/.ssh/authorized_keys
chmod 600 /root/.ssh/authorized_keys

/usr/sbin/sshd || echo "WARN: sshd would not start; objectives 5 and 6 cannot be read"

# --------------------------------------------------------------- logging ---
# r2 is on the collector's own segment, so these messages need no tunnel.
# That makes r2 the right device to test the logging half with first: if r2's
# messages do not arrive, the collector is the problem, not the network.
syslogd -R 192.168.20.10:514 \
  || echo "WARN: busybox syslogd would not start; remote logging from r2 is off"

exec snmpd -f -Lo -c /etc/snmp/snmpd.conf
