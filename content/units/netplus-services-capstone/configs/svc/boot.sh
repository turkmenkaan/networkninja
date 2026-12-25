#!/bin/sh
# svc - the services host, 192.168.60.10/24 (CHALLENGE starting state).
#
# Addressed, routed, and carrying the two service packages this lab needs.
# Neither service is configured to do anything: /etc/dnsmasq.conf is a comment
# header, /etc/chrony/chrony.conf is a comment header, and chronyd is not
# started. Everything those two files should contain is the exercise.
#
#   eth1 192.168.60.10/24, default via 192.168.60.1
#
# Bind-mount guard. Docker silently creates the host side of a bind mount as an
# empty DIRECTORY when it cannot see the source path, and the service then
# starts on defaults with nothing in the logs. Fail loudly instead.
if [ ! -f /etc/dnsmasq.conf ]; then
  echo "FATAL: /etc/dnsmasq.conf is not a regular file. The bind mount did not"
  echo "land - on macOS this happens when the lab directory sits outside the"
  echo "paths your Docker VM shares (usually only your home directory)."
  exit 1
fi

if [ ! -f /etc/chrony/chrony.conf ]; then
  echo "FATAL: /etc/chrony/chrony.conf is not a regular file. The bind mount"
  echo "did not land - see the note above."
  exit 1
fi

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# bind-tools supplies dig. chrony is installed but NOT started.
# TO-CONFIRM: package names on alpine:3.22. The chrony package name has no
# precedent anywhere in this repo, and neither does its config path.
apk add --no-cache iproute2 iputils bind-tools jq dnsmasq chrony \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.60.10/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. That management network carries a working DNS
# resolver, so leaving this route in place lets name resolution succeed for
# reasons that have nothing to do with the server you are about to build.
ip route del default 2>/dev/null || true
ip route add default via 192.168.60.1

# dnsmasq starts so that this node has a foreground PID 1 and so that the
# service is there to talk to. With an empty config file it answers nothing
# useful, which is the correct starting state for a blank slate.
# `-k` keeps it in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM: flags of the packaged version.
exec dnsmasq -k --conf-file=/etc/dnsmasq.conf
