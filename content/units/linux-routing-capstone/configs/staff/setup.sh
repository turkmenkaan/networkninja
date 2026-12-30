#!/bin/sh
# Starting state for staff (CHALLENGE LAB): a LAN host. Fully configured.
while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done
ip addr add 192.168.1.10/24 dev eth1
ip link set eth1 up
ip route add default via 192.168.1.1
echo "staff: lab ready"
