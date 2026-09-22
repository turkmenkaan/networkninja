#!/bin/sh
# collector - SITE B management host (SOLUTION).
#
# Addressing as shipped, plus the two services that make this machine a
# management plane rather than a spare host: rsyslog listening for everybody
# else's logs, and sshd so the jump host can get in.
#
# PID 1 NOTE: sshd daemonizes and is started first; rsyslogd is `exec`ed in
# the foreground with -n and is therefore PID 1. rsyslogd gets the foreground
# because it is the service this node exists for, and because -n keeps its
# complaints in `docker logs` where you can read them.

if [ ! -f /etc/rsyslog.conf ]; then
  echo "FATAL: /etc/rsyslog.conf is not a regular file. The bind mount did not"
  echo "land - on macOS this happens when the lab directory sits outside the"
  echo "paths your Docker VM shares (usually only your home directory)."
  exit 1
fi

apk add --no-cache iproute2 iputils net-snmp-tools rsyslog openssh curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.20.10/24 dev eth1
ip link set eth1 up

ip route del default 2>/dev/null || true
ip route add default via 192.168.20.1

# ------------------------------------------------------------------ sshd ---
ssh-keygen -A 2>/dev/null || echo "WARN: ssh-keygen -A failed; sshd will not start"

# One interface, one ListenAddress. Binding the lab address explicitly rather
# than leaving the packaged default of "everything" also keeps sshd off eth0,
# containerlab's management network, which reaches every node in this lab and
# is not part of the design.
cat > /etc/ssh/sshd_config <<'EOF'
ListenAddress 192.168.20.10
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

/usr/sbin/sshd || echo "WARN: sshd would not start; objective 5 cannot pass"

# --------------------------------------------------------------- rsyslog ---
# The file every remote message lands in. Creating it here rather than
# letting rsyslog create it means `tail` works from the first second, which
# matters when you are trying to tell "nothing arrived" from "nothing is
# listening".
touch /var/log/remote.log

# Foreground (-n), so this is PID 1. TO-CONFIRM: the flag and the binary name
# on alpine:3.22; rsyslog has no precedent anywhere in this repo.
exec rsyslogd -n
