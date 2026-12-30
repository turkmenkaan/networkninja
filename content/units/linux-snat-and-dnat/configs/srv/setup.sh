#!/bin/sh
# Starting state for srv (GUIDED LAB): fully configured; nothing to change here.
while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done
ip addr add 192.168.2.20/24 dev eth1
ip link set eth1 up
ip route add default via 192.168.2.1

mkdir -p /www && echo "srv ok" > /www/index.html
httpd -p 80 -h /www

echo "srv: lab ready"
