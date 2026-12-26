#!/bin/sh
# r1 - branch router.
#
# Segment gateways, per the branch addressing plan:
#   Sales        10.0.0.0/26     gw 10.0.0.1     eth1
#   Engineering  10.0.0.64/27    gw 10.0.0.65    eth2
#   Ops          10.0.0.96/28    gw 10.0.0.97    eth3
#   Guest        10.0.0.112/29   gw 10.0.0.113   eth4
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Forward between segments. Without this the branch router is four separate
# hosts wearing a trenchcoat.
sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3 4; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, lab traffic can leave through eth0
# instead of following the branch routing. r1 needs no default route: every
# segment is directly connected.
ip route del default 2>/dev/null || true

ip addr add 10.0.0.1/26 dev eth1
ip addr add 10.0.0.65/27 dev eth2
ip addr add 10.0.0.97/28 dev eth3
ip addr add 10.0.0.113/29 dev eth4
ip addr add 10.0.0.118/29 dev eth4

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
