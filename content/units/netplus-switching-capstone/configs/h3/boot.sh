#!/bin/sh
# h3 - VLAN 10 staff host, right closet (CHALLENGE starting state: addressing only).
#
# This host is finished. It has its address and a default route to the gateway
# its VLAN is supposed to have. Nothing about that gateway exists yet: no VLAN
# carries this host's frames, no trunk carries them to the router, and the
# router has no interface in this subnet. That is the lab.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 10.0.10.13/24 dev eth1

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it is what makes this exercise real: the
# only way off this segment is the one you build.
ip route del default 2>/dev/null || true

# 10.0.10.1 is on-link as far as the kernel is concerned, so this route
# installs cleanly even though nothing answers there yet.
ip route add default via 10.0.10.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
