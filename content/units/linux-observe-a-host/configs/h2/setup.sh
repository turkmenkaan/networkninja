#!/bin/sh
# Boot-time setup for h2 (OBSERVATION LAB: the host boots fully configured).
# Run by topology.clab.yml after packages are installed.

while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done

ip addr add 10.0.0.2/24 dev eth1
ip link set eth1 up

# A stand-in for a LAN behind h2: a dummy interface holding 10.20.0.1/24.
ip link add lan0 type dummy
ip addr add 10.20.0.1/24 dev lan0
ip link set lan0 up

# A service to find with ss: an iperf3 server on TCP 5201, as a daemon.
iperf3 -s -D

echo "h2: lab ready"
