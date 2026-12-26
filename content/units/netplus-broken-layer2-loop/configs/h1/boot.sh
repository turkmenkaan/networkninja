#!/bin/sh
# h1 - reception workstation, ground floor. Cabled to sw1 eth1.
# 10.0.10.11/24, one flat subnet, no VLANs, no router in this building.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing bind
# source as an empty DIRECTORY and the node would otherwise boot on defaults
# with nothing in the logs.

apk add --no-cache iproute2 iputils tcpdump jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 10.0.10.11/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Every conversation this host has is with a neighbour
# on its own subnet, so delete the management default and make sure nothing
# quietly leaves through eth0 instead.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
