#!/bin/sh
# Starting state for isp-a (CHALLENGE LAB): stands in for an ISP and "the internet".
# Fully configured; nothing to change here.
while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done
ip addr add 100.64.1.1/30 dev eth1
ip link set eth1 up

# "The internet": one well-known address, held on a dummy interface. Both ISPs
# hold the same address, as two paths to the same destination.
ip link add inet0 type dummy
ip addr add 198.51.100.1/32 dev inet0
ip link set inet0 up

# No NAT in this module, so the ISP routes the site's LANs back to it.
ip route add 192.168.0.0/16 via 100.64.1.2
echo "isp-a: lab ready"
