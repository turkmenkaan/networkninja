#!/bin/sh
# Boot-time setup for h1 (OBSERVATION LAB: the host boots fully configured).
# Run by topology.clab.yml after packages are installed.

# containerlab wires eth1 in after the container starts; wait for it.
while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done

ip addr add 10.0.0.1/24 dev eth1
ip link set eth1 up

# h2 has a second network, 10.20.0.0/24, behind it. Reach it via h2.
ip route add 10.20.0.0/24 via 10.0.0.2

echo "h1: lab ready"
