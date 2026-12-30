#!/bin/sh
# Starting state for inet (CHALLENGE LAB): fully configured; nothing to change here.
while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done
ip addr add 203.0.113.10/24 dev eth1
ip link set eth1 up
# "inet" stands in for the internet. Like the real one, it has no route to
# private addresses (192.168.0.0/16): only gw's public address, 203.0.113.2,
# is reachable from here.

mkdir -p /www && echo "internet ok" > /www/index.html
httpd -p 80 -h /www

echo "inet: lab ready"
