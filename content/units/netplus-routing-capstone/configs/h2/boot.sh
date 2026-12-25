#!/bin/sh
# h2 - SITE B host, 192.168.20.11/24 (boots fully configured).
#
# Site B sits behind r2, which is also the internet edge. That is deliberate:
# the hub's own LAN is the easiest one to get right and the easiest one to
# accidentally leave translated when it should not be.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.20.11/24 dev eth1
ip link set eth1 up

# Containerlab's management default route has to go, or off-segment traffic
# quietly leaves through eth0 and none of this lab means anything.
ip route del default 2>/dev/null || true
ip route add default via 192.168.20.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
