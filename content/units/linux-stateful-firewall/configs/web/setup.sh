#!/bin/sh
# Starting state for web (GUIDED LAB): an inside server. Fully configured.
while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done
ip addr add 10.10.0.10/24 dev eth1
ip link set eth1 up
ip route add default via 10.10.0.1

# The public website on port 80...
mkdir -p /www && echo "web ok" > /www/index.html
httpd -p 80 -h /www
# ...and an admin page on port 8080 that must not be reachable from outside.
mkdir -p /admin && echo "web admin" > /admin/index.html
httpd -p 8080 -h /admin

echo "web: lab ready"
