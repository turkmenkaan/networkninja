#!/bin/sh
# r1 - the router (OBSERVATION LAB: boots fully configured).
#
# Bind-mount guard. Docker silently creates the host side of a bind mount as an
# empty DIRECTORY when it cannot see the source path, and a service then starts
# on defaults with nothing in the logs. Fail loudly instead.
if [ ! -f /etc/dnsmasq.conf ]; then
  echo "FATAL: /etc/dnsmasq.conf is not a regular file. The bind mount did not"
  echo "land - on macOS this happens when the lab directory sits outside the"
  echo "paths your Docker VM shares (usually only your home directory)."
  exit 1
fi

# alpine:3.22 ships busybox only. busybox `ip` has no JSON output (`ip -j`) and
# busybox has no `ss`, `dig`, `tcpdump` or `traceroute`, so the real tools come
# from packages. TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils bind-tools tcpdump traceroute curl jq dnsmasq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only forwards between interfaces when told to. Without this, r1 is
# three separate hosts wearing a trenchcoat. TO-CONFIRM: needs a writable
# /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# One gateway address per segment. Reset each interface to a known state first,
# so a redeploy never leaves a stale address behind.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 10.0.10.1/24 dev eth1
ip link set eth1 up

ip link set eth2 down
ip addr flush dev eth2
ip addr add 10.0.20.1/24 dev eth2
ip link set eth2 up

ip link set eth3 down
ip addr flush dev eth3
ip addr add 10.0.30.1/24 dev eth3
ip link set eth3 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, traffic that should be following the
# lab's routing quietly leaves through eth0 instead, which hides exactly the
# faults these labs are built to teach. r1 needs no default route at all: every
# lab segment is directly connected to it.
ip route del default 2>/dev/null || true

# The lab's DNS zone, so `dig` has something real to ask. Running a resolver
# properly is Module 5; here it is pre-staged scenery.
# `-k` keeps dnsmasq in the foreground, which is what PID 1 has to do or the
# container exits. TO-CONFIRM: flag and config accepted by the packaged version.
exec dnsmasq -k --conf-file=/etc/dnsmasq.conf
