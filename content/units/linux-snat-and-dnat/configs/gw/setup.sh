#!/bin/sh
# Starting state for gw (GUIDED LAB): a home-router-style gateway. All
# interfaces are addressed and it forwards, but there is no NAT yet.
for i in eth1 eth2 eth3; do while ! ip link show $i >/dev/null 2>&1; do sleep 0.2; done; done
ip addr add 192.168.1.1/24 dev eth1     # LAN with pc
ip addr add 192.168.2.1/24 dev eth2     # server LAN with srv
ip addr add 203.0.113.2/24 dev eth3     # WAN: gw's one public address
for i in eth1 eth2 eth3; do ip link set $i up; done
ip route add default via 203.0.113.10
sysctl -qw net.ipv4.ip_forward=1
echo "gw: lab ready"
