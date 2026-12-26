#!/bin/sh
# r3 - the LAN B edge router (GUIDED starting state).
#
# What is pre-staged: the tools, forwarding, every interface addressed and up,
# and the management default route removed.
# What is yours: the static routes, which are the mirror image of r1's,
# including r3's OWN floating backup for the return path. A reply that cannot
# get home is just as broken as a request that never arrives.
#
#   eth1  10.0.23.3/24   toward r2, the PRIMARY path to LAN A
#   eth2  10.0.30.1/24   LAN B, h2's gateway
#   eth3  10.0.13.3/24   toward r1, the direct BACKUP link
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only forwards between interfaces when told to.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# See the note in configs/r1/boot.sh. TO-CONFIRM.
sysctl -w net.ipv4.conf.all.ignore_routes_with_linkdown=1 2>/dev/null || true

# Bring every lab interface up and address it. Addressing is not the exercise.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.23.3/24 dev eth1
ip addr add 10.0.30.1/24 dev eth2
ip addr add 10.0.13.3/24 dev eth3

# Containerlab's management default route has to go. See configs/r1/boot.sh.
ip route del default 2>/dev/null || true

# TODO 5: teach r3 the two subnets it is not connected to, the long way round.
#   The r1-r2 transit link:
#     ip route add 10.0.12.0/24 via 10.0.23.2 dev eth1
#   LAN A, through r2. The PRIMARY return path, matching r1's choice:
#     ip route add 10.0.10.0/24 via 10.0.23.2 dev eth1 metric 100
#
# TODO 6: r3's own floating backup to LAN A, over the direct link to r1.
#     ip route add 10.0.10.0/24 via 10.0.13.1 dev eth3 metric 200
#
#   Do not skip this one because r1 already has a backup. Each router fails
#   over on its own, using only what its own links tell it. If only r1 floats,
#   requests reach h2 over the direct link and the replies still walk into the
#   broken path, which looks exactly like a one-way network.
#
# You can add these live instead, without redeploying:
#   docker exec -it clab-netplus-static-routing-and-default-route-r3 \
#     ip route add 10.0.10.0/24 via 10.0.23.2 dev eth1 metric 100

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
