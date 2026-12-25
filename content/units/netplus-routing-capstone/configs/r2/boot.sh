#!/bin/sh
# r2 - SITE B router, hub, and internet edge (CHALLENGE starting state:
# addressing only).
#
# Interfaces addressed and up, forwarding on, management default route gone.
# There are no static routes on this router and no translation rules anywhere
# in this directory. Both are your job.
#
#   eth1 192.168.20.1/24   Site B LAN, h2 lives here
#   eth2 10.0.12.2/24      point to point to r1
#   eth3 10.0.23.2/24      point to point to r3
#   eth4 203.0.113.1/24    the internet edge, net lives on the far side
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils nftables conntrack-tools curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3 4; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 192.168.20.1/24 dev eth1
ip addr add 10.0.12.2/24 dev eth2
ip addr add 10.0.23.2/24 dev eth3
ip addr add 203.0.113.1/24 dev eth4

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it is what makes this exercise real: the
# only path between the sites, and the only path to the outside, is the one
# you build.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
