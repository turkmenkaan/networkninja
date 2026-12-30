#!/bin/sh
# Reference solution for linux-build-docker0, part 1 of 2. Run on h1:
#   docker exec -i clab-linux-build-docker0-h1 sh < solution/h1/solution.sh

# Docker's default bridge network: docker0 with the gateway 172.17.0.1/16.
ip link add docker0 type bridge
ip addr add 172.17.0.1/16 dev docker0
ip link set docker0 up

# Three "containers": a namespace each, wired to docker0 by a veth pair.
# Like Docker, the end inside the container is called eth0.
for i in 1 2 3; do
  ip netns add c$i
  ip link add veth-c$i type veth peer name eth0 netns c$i
  ip link set veth-c$i master docker0
  ip link set veth-c$i up
  ip -n c$i addr add 172.17.0.$((i + 1))/16 dev eth0
  ip -n c$i link set lo up
  ip -n c$i link set eth0 up
  ip -n c$i route add default via 172.17.0.1
done

# Route between docker0 and eth1.
sysctl -w net.ipv4.ip_forward=1
