#!/bin/sh
# h1 - Front Office host (SOLUTION).
#
# Addressed from the reference VLSM plan.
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
ip addr add 10.0.4.126/25 dev eth1

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it is what makes this exercise real: the
# only way off this segment is the one you build.
ip route del default 2>/dev/null || true

ip route add default via 10.0.4.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
