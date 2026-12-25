#!/bin/sh
# r1 - router on a stick (CHALLENGE starting state: no subinterfaces).
#
# eth1 is up, forwarding is on, and the management default route is gone. This
# router has no address anywhere and no VLAN subinterfaces, so right now it can
# neither receive a tagged frame nor route between anything.
#
# Which VLANs get a subinterface here is the most consequential decision in the
# lab, and so is which VLAN does not get one.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Forward between VLANs, so that inter-VLAN routing is a question of interfaces
# and tags and not of a missing sysctl.
sysctl -w net.ipv4.ip_forward=1

ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it is what makes this exercise real: the
# only path between VLANs is the one you build.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
