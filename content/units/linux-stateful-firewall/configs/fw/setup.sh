#!/bin/sh
# Starting state for fw (GUIDED LAB): a router between the outside (eth1) and
# the inside (eth2). It forwards, and it has NO firewall rules: everything is
# open. You build the firewall.
for i in eth1 eth2; do while ! ip link show $i >/dev/null 2>&1; do sleep 0.2; done; done
ip addr add 203.0.113.1/24 dev eth1
ip addr add 10.10.0.1/24 dev eth2
ip link set eth1 up
ip link set eth2 up
sysctl -qw net.ipv4.ip_forward=1

# fw's own management page on port 9000: inside only, once you're done.
mkdir -p /mgmt && echo "fw admin" > /mgmt/index.html
httpd -p 9000 -h /mgmt

echo "fw: lab ready"
