#!/bin/sh
# r2 - the middle router on the primary path (GUIDED starting state).
#
# What is pre-staged: the tools, forwarding, both interfaces addressed and up,
# and the management default route removed.
# What is yours: the static routes. r2 is pure transit, it has no LAN of its
# own, and it is connected to two subnets out of five.
#
#   eth1  10.0.12.2/24   toward r1
#   eth2  10.0.23.2/24   toward r3
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Without forwarding, r2 accepts packets addressed to itself and drops
# everything it was supposed to pass along.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# See the note in configs/r1/boot.sh. TO-CONFIRM.
sysctl -w net.ipv4.conf.all.ignore_routes_with_linkdown=1 2>/dev/null || true

# Bring every lab interface up and address it. Addressing is not the exercise.
for i in 1 2; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.12.2/24 dev eth1
ip addr add 10.0.23.2/24 dev eth2

# Containerlab's management default route has to go before you install one of
# your own below, or you will have two defaults and the wrong one may win.
ip route del default 2>/dev/null || true

# TODO 3: teach r2 the three subnets it is not connected to.
#   Start hop by hop, one line per missing subnet:
#     ip route add 10.0.30.0/24 via 10.0.23.3 dev eth2     # LAN B, behind r3
#     ip route add 10.0.10.0/24 via 10.0.12.1 dev eth1     # LAN A, behind r1
#     ip route add 10.0.13.0/24 via 10.0.12.1 dev eth1     # the backup link
#
# TODO 4 (the lab's default-route step): the last two lines both point out of
#   eth1 at r1, and between them they cover everything r2 does not already
#   know. That is exactly what a default route is for. Replace them with one
#   line and let longest prefix match keep LAN B pointed at r3:
#     ip route add 10.0.30.0/24 via 10.0.23.3 dev eth2
#     ip route add default via 10.0.12.1 dev eth1
#
# You can add these live instead, without redeploying:
#   docker exec -it clab-netplus-static-routing-and-default-route-r2 \
#     ip route add 10.0.30.0/24 via 10.0.23.3 dev eth2

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
