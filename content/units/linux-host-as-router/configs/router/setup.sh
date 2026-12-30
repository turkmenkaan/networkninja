#!/bin/sh
# Starting state for router (GUIDED LAB): addresses on both sides, but IPv4
# forwarding OFF, like a freshly installed server. (Lab containers otherwise
# inherit forwarding=1 from the Docker host.)

for i in eth1 eth2; do while ! ip link show $i >/dev/null 2>&1; do sleep 0.2; done; done

ip addr add 10.1.0.1/24 dev eth1    # LAN A
ip addr add 10.2.0.1/24 dev eth2    # LAN B
ip link set eth1 up
ip link set eth2 up

sysctl -qw net.ipv4.ip_forward=0

echo "router: lab ready"
