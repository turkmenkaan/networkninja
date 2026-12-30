#!/bin/sh
# Starting state for gw (CHALLENGE LAB: blank slate). Interfaces are addressed,
# the default route points at the internet, and forwarding is on. No firewall
# and no NAT: everything else is yours to build.
for i in eth1 eth2 eth3; do while ! ip link show $i >/dev/null 2>&1; do sleep 0.2; done; done
ip addr add 192.168.1.1/24 dev eth1     # LAN with pc
ip addr add 172.16.0.1/24 dev eth2      # DMZ with srv
ip addr add 203.0.113.2/24 dev eth3     # WAN: gw's one public address
for i in eth1 eth2 eth3; do ip link set $i up; done
ip route add default via 203.0.113.10
sysctl -qw net.ipv4.ip_forward=1

# gw's own management page on port 9000: LAN only, once you're done.
mkdir -p /mgmt && echo "gw admin" > /mgmt/index.html
httpd -p 9000 -h /mgmt

echo "gw: lab ready"
