#!/bin/sh
# r1 - SITE A router (CHALLENGE starting state: addressing only).
#
# Interfaces addressed and up, forwarding on, management default route gone.
# There are no static routes on this router and no translation rules anywhere
# in this directory. Both are your job, and so is working out which router
# needs which.
#
#   eth1 192.168.10.1/24   Site A LAN, h1 lives here
#   eth2 10.0.12.1/24      point to point to r2
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# iproute2 for `ip -j`, nftables and conntrack-tools so that every router has
# the same toolbox and the packaging tells you nothing about which one is the
# edge. TO-CONFIRM: package names on alpine:3.22.
apk add --no-cache iproute2 iputils nftables conntrack-tools curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Forward between interfaces, so that routing is a question of routes and not
# of a missing sysctl.
sysctl -w net.ipv4.ip_forward=1

for i in 1 2; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 192.168.10.1/24 dev eth1
ip addr add 10.0.12.1/24 dev eth2

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it is what makes this exercise real: the
# only path off this site is the one you build.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
