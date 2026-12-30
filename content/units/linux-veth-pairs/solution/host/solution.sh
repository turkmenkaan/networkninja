#!/bin/sh
# Reference solution for linux-veth-pairs. Run inside the host node:
#   docker exec -i clab-linux-veth-pairs-host sh < solution/host/solution.sh

# Two namespaces.
ip netns add red
ip netns add blue

# One veth pair, created with each end already inside its namespace.
ip link add veth-red netns red type veth peer name veth-blue netns blue

# Addresses, then bring everything up (loopback too: it starts down).
ip -n red  addr add 10.0.0.1/24 dev veth-red
ip -n blue addr add 10.0.0.2/24 dev veth-blue
ip -n red  link set lo up
ip -n blue link set lo up
ip -n red  link set veth-red up
ip -n blue link set veth-blue up

# Give IPv6 duplicate address detection a moment, then prove both ways.
sleep 2
ip netns exec red ping -c 2 10.0.0.2
ip netns exec red ping -6 -c 2 -I veth-red ff02::1
