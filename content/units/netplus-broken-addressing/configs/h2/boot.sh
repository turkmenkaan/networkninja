#!/bin/sh
# h2 - Engineering workstation.
# Segment: Engineering 10.0.0.64/27, gateway 10.0.0.65
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 10.0.0.94/27 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, off-segment traffic leaves through
# eth0 instead of the branch router. Delete it, then install the real default.
ip route del default 2>/dev/null || true
ip route add default via 10.0.0.65

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
