#!/bin/sh
# r1 - SITE A router (SOLUTION).
#
# Addressing as shipped, plus the one thing a spoke needs: a way to reach
# everything that is not its own LAN. Site A's only neighbour is r2, so one
# default route covers the other two sites AND the internet. A spoke with a
# single exit does not need to know the difference.
#
# The explicit alternative, if you prefer routes that state their intent:
#   ip route add 192.168.20.0/24 via 10.0.12.2
#   ip route add 192.168.30.0/24 via 10.0.23.2   # wrong on purpose? No:
#                                                # via 10.0.12.2, r2 is the
#                                                # only next hop r1 can use.
#   ip route add 203.0.113.0/24 via 10.0.12.2
# Three routes that a single default route already covers. Both pass.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils nftables conntrack-tools curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1

for i in 1 2; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 192.168.10.1/24 dev eth1
ip addr add 10.0.12.1/24 dev eth2

ip route del default 2>/dev/null || true

# Everything that is not Site A leaves through r2. This single line also
# carries the return half of the port forward: the reply from h1 to a host
# out on 203.0.113.0/24 matches it.
ip route add default via 10.0.12.2

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
