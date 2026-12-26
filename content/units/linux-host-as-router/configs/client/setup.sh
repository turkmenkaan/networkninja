#!/bin/sh
# Starting state for client (GUIDED LAB): addresses only, no routes to
# other networks.

# containerlab wires lab links in after the container starts; wait for them.
for i in eth1 eth2; do while ! ip link show $i >/dev/null 2>&1; do sleep 0.2; done; done

ip addr add 10.1.0.10/24 dev eth1   # LAN A, towards router
ip addr add 10.9.0.1/24 dev eth2    # backup link, straight to server
ip link set eth1 up
ip link set eth2 up

echo "client: lab ready"
