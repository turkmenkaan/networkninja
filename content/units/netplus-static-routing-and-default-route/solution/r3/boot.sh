#!/bin/sh
# r3 - the LAN B edge router (SOLUTION).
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
ip addr add 10.0.23.3/24 dev eth1
ip addr add 10.0.30.1/24 dev eth2
ip addr add 10.0.13.3/24 dev eth3

ip route del default 2>/dev/null || true

# SOLUTION: the two subnets r3 is not connected to, reached the long way.
ip route add 10.0.12.0/24 via 10.0.23.2 dev eth1
ip route add 10.0.10.0/24 via 10.0.23.2 dev eth1 metric 100

# SOLUTION: r3's own floating backup for the RETURN path. Without this, a
# failover at r1 produces a one-way network: requests arrive over the direct
# link and replies walk back into the broken path.
ip route add 10.0.10.0/24 via 10.0.13.1 dev eth3 metric 200

exec tail -f /dev/null
