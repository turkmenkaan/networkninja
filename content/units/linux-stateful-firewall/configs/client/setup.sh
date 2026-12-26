#!/bin/sh
# Starting state for client (GUIDED LAB): an outside host. Fully configured.
while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done
ip addr add 203.0.113.10/24 dev eth1
ip link set eth1 up
ip route add 10.10.0.0/24 via 203.0.113.1

# A web server out here, so inside hosts have somewhere to connect to.
mkdir -p /www && echo "client ok" > /www/index.html
httpd -p 80 -h /www

echo "client: lab ready"
