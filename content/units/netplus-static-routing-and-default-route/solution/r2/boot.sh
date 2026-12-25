#!/bin/sh
# r2 - the middle router on the primary path (SOLUTION).
# The completed configuration for this node. See solution/solution.mdx.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1
sysctl -w net.ipv4.conf.all.ignore_routes_with_linkdown=1 2>/dev/null || true

for i in 1 2; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.12.2/24 dev eth1
ip addr add 10.0.23.2/24 dev eth2

ip route del default 2>/dev/null || true

# SOLUTION: LAN B is specifically behind r3, so it needs its own route.
ip route add 10.0.30.0/24 via 10.0.23.3 dev eth2

# SOLUTION: everything else r2 does not know (LAN A and the r1-r3 backup
# link) is behind r1, so one default route covers both. Longest prefix match
# means the /24 above still wins for LAN B traffic.
ip route add default via 10.0.12.1 dev eth1

exec tail -f /dev/null
