#!/bin/sh
# Starting state for server (GUIDED LAB): addresses only, no routes to other
# networks, and STRICT reverse-path filtering, as several distributions
# enable by default.

for i in eth1 eth2; do while ! ip link show $i >/dev/null 2>&1; do sleep 0.2; done; done

ip addr add 10.2.0.10/24 dev eth1   # LAN B, towards router
ip addr add 10.9.0.2/24 dev eth2    # backup link, straight to client
ip link set eth1 up
ip link set eth2 up

sysctl -qw net.ipv4.conf.all.rp_filter=1

echo "server: lab ready"
