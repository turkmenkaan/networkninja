#!/bin/sh
# r1 - the LAN A edge router (SOLUTION).
# The completed configuration for this node. See solution/solution.mdx.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1
sysctl -w net.ipv4.conf.all.ignore_routes_with_linkdown=1 2>/dev/null || true

for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.10.1/24 dev eth1
ip addr add 10.0.12.1/24 dev eth2
ip addr add 10.0.13.1/24 dev eth3

ip route del default 2>/dev/null || true

# SOLUTION: the two subnets r1 is not connected to, reached the long way.
ip route add 10.0.23.0/24 via 10.0.12.2 dev eth2
ip route add 10.0.30.0/24 via 10.0.12.2 dev eth2 metric 100

# SOLUTION: the floating backup. Same prefix, higher metric, so the kernel
# keeps it in the table and ignores it while the metric-100 route is usable.
ip route add 10.0.30.0/24 via 10.0.13.3 dev eth3 metric 200

exec tail -f /dev/null
