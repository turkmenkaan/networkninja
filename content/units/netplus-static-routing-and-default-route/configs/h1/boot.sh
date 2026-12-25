#!/bin/sh
# h1 - the LAN A host (fully configured, nothing here is yours).
#
# This host is complete on purpose. Routing is the entire exercise in this
# lab, so if a ping from h1 fails, the fault is in a router's routing table
# and nowhere else. That is worth more than another round of addressing
# practice.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq traceroute \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state and bring it up.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. In a routing lab that route is poison: it gives
# every node a way to reach things WITHOUT the routing you are supposed to
# build, so a completely unrouted network can still look alive. Delete it
# before anything else.
ip route del default 2>/dev/null || true

# LAN A. The default route points at r1's eth1, this segment's gateway.
ip addr add 10.0.10.11/24 dev eth1
ip route add default via 10.0.10.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
