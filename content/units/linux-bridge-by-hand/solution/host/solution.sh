#!/bin/sh
# Reference solution for linux-bridge-by-hand. Run inside the host node:
#   docker exec -i clab-linux-bridge-by-hand-host sh < solution/host/solution.sh

# The bridge: a virtual switch, plus an address so it can be the gateway.
ip link add br0 type bridge
ip addr add 192.168.10.1/24 dev br0
ip link set br0 up

# Three namespaces, each wired to the bridge by a veth pair. The end inside
# the namespace is renamed eth0, just as Docker does for containers.
for i in 1 2 3; do
  ip netns add ns$i
  ip link add veth-ns$i type veth peer name eth0 netns ns$i
  ip link set veth-ns$i master br0
  ip link set veth-ns$i up
  ip -n ns$i addr add 192.168.10.1$i/24 dev eth0
  ip -n ns$i link set lo up
  ip -n ns$i link set eth0 up
  ip -n ns$i route add default via 192.168.10.1
done

sleep 2
ip netns exec ns1 ping -c 2 192.168.10.13
ip netns exec ns2 ping -c 2 192.168.10.1
bridge fdb show br br0 | grep -v permanent
