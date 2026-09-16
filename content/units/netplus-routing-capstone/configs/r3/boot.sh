#!/bin/sh
# r3 - SITE C router (CHALLENGE starting state: addressing only).
#
# Interfaces addressed and up, forwarding on, management default route gone.
# There are no static routes on this router and no translation rules anywhere
# in this directory. Both are your job.
#
#   eth1 192.168.30.1/24   Site C LAN, h3 lives here
#   eth2 10.0.23.3/24      point to point to r2
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils nftables conntrack-tools curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1

for i in 1 2; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 192.168.30.1/24 dev eth1
ip addr add 10.0.23.3/24 dev eth2

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it is what makes this exercise real: the
# only path off this site is the one you build.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
