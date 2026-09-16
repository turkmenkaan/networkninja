#!/bin/sh
# r1 - the LAN A edge router (GUIDED starting state).
#
# What is pre-staged: the tools, forwarding, every interface addressed and up,
# and the management default route removed.
# What is yours: the static routes. r1 is directly connected to three subnets
# and knows nothing about the other two.
#
#   eth1  10.0.10.1/24   LAN A, h1's gateway
#   eth2  10.0.12.1/24   toward r2, the PRIMARY path to LAN B
#   eth3  10.0.13.1/24   toward r3, the direct BACKUP link
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only forwards between interfaces when told to. Without this, r1
# is three separate hosts wearing a trenchcoat.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# Make a route over a dead link lose the selection. This is the knob the
# floating backup leans on: when eth2 loses carrier, the metric-100 route
# through r2 must stop being chosen so the metric-200 route can take over.
# TO-CONFIRM that this sysctl exists here and that it applies to a veth whose
# FAR end was downed. See item 6 in topology.clab.yml.
sysctl -w net.ipv4.conf.all.ignore_routes_with_linkdown=1 2>/dev/null || true

# Bring every lab interface up and address it. Addressing is not the exercise.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.10.1/24 dev eth1
ip addr add 10.0.12.1/24 dev eth2
ip addr add 10.0.13.1/24 dev eth3

# Containerlab's management default route has to go, and in THIS lab it is the
# difference between grading something and grading nothing: with a default
# route out of eth0, r1 has somewhere to send every packet it has no real
# route for, and a network with zero static routes can still look alive.
ip route del default 2>/dev/null || true

# TODO 1: teach r1 the two subnets it is not connected to, the long way round.
#   The r2-r3 transit link:
#     ip route add 10.0.23.0/24 via 10.0.12.2 dev eth2
#   LAN B, through r2. The metric is what makes this the PRIMARY:
#     ip route add 10.0.30.0/24 via 10.0.12.2 dev eth2 metric 100
#
# TODO 2: the floating backup to LAN B, over the direct link to r3.
#   Same prefix, same table, HIGHER metric, so it sits dormant until the
#   route above stops being usable. Linux has no administrative distance;
#   metric is the knob. Lower wins.
#     ip route add 10.0.30.0/24 via 10.0.13.3 dev eth3 metric 200
#
# You can add these live instead, without redeploying:
#   docker exec -it clab-netplus-static-routing-and-default-route-r1 \
#     ip route add 10.0.30.0/24 via 10.0.12.2 dev eth2 metric 100

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
