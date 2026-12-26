#!/bin/sh
# Starting state for gw (GUIDED LAB): the site gateway. Both LANs and both
# uplinks are addressed, forwarding is on, and the main table's default route
# uses isp-a. Everything leaves via isp-a until you add policy routing.
for i in eth1 eth2 eth3 eth4; do while ! ip link show $i >/dev/null 2>&1; do sleep 0.2; done; done

ip addr add 192.168.1.1/24 dev eth1     # staff LAN
ip addr add 192.168.2.1/24 dev eth2     # guest LAN
ip addr add 100.64.1.2/30 dev eth3      # uplink to isp-a
ip addr add 100.64.2.2/30 dev eth4      # uplink to isp-b
for i in eth1 eth2 eth3 eth4; do ip link set $i up; done

ip route add default via 100.64.1.1

sysctl -qw net.ipv4.ip_forward=1
# Strict reverse-path filtering, as several distributions enable by default.
sysctl -qw net.ipv4.conf.all.rp_filter=1

echo "gw: lab ready"
