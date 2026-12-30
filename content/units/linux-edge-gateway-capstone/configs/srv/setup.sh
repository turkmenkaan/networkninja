#!/bin/sh
# Starting state for srv (CHALLENGE LAB): a DMZ server. Fully configured;
# nothing to change here.
while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done
ip addr add 172.16.0.20/24 dev eth1
ip link set eth1 up
ip route add default via 172.16.0.1

# The public website on port 80...
mkdir -p /www && echo "srv ok" > /www/index.html
httpd -p 80 -h /www
# ...and an admin page on 8080, for the LAN only.
mkdir -p /admin && echo "srv admin" > /admin/index.html
httpd -p 8080 -h /admin

echo "srv: lab ready"
