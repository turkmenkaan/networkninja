#!/bin/sh
# r1 - router on a stick (SOLUTION).
#
# Two subinterfaces on the single trunk, one per routed VLAN, each holding the
# .1 gateway address of its subnet. VLAN 30 gets nothing here, deliberately:
# see solution/solution.mdx.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1

ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

ip route del default 2>/dev/null || true

# One VLAN subinterface per routed VLAN. The parent eth1 stays unaddressed: it
# carries only tagged frames, and an untagged frame arriving on it belongs to
# no VLAN this router serves.
ip link add link eth1 name eth1.10 type vlan id 10
ip link add link eth1 name eth1.20 type vlan id 20

ip addr add 10.0.10.1/24 dev eth1.10
ip addr add 10.0.20.1/24 dev eth1.20

ip link set eth1.10 up
ip link set eth1.20 up

# There is no eth1.30, and that omission is the entire isolation mechanism for
# VLAN 30. With no interface in 10.0.30.0/24, this router holds no connected
# route to it and cannot forward a packet there no matter who asks.

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
