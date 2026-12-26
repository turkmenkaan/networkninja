#!/bin/sh
# net - the outside world, 203.0.113.10/24 (boots fully configured).
#
# This node is the whole point of the NAT half of the lab, and its most
# important property is what it does NOT have: any route into 192.168.0.0/16.
# It cannot reach a private address even if one is handed to it, which is
# exactly how a real internet host behaves. So a packet that arrives here
# still wearing its private source address is a packet whose reply goes
# nowhere, and translation stops being an abstraction.
#
# DO NOT add a route into private space here to "make it work". The spec is
# written on the assumption that this node is deaf to 192.168.x.x.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils curl jq busybox-extras \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip addr add 203.0.113.10/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it leaves this node with exactly one
# connected route, 203.0.113.0/24, and nothing else. No default. No route
# into private space. That is the design.
ip route del default 2>/dev/null || true

# Guard the page binds before serving them.
if [ ! -f /www/index.html ] || [ ! -f /www/cgi-bin/whoami ]; then
  echo "FATAL: /www content is not a regular file. A bind mount did not land."
  exit 1
fi

# Bind mounts carry the host's file mode, and a CGI script that is not
# executable is a 404 with no explanation. Force it.
chmod 0755 /www/cgi-bin/whoami 2>/dev/null || echo "WARN: could not chmod /www/cgi-bin/whoami"

# busybox httpd on TCP 80, foreground so it is PID 1. /www/cgi-bin/whoami
# reports the source address this node sees, which is how the lab proves that
# many inside hosts arrive wearing one outside address.
# TO-CONFIRM: busybox CGI support is a compile-time feature on alpine:3.22.
# tasks.yaml documents the fallback if it turns out to be missing.
exec httpd -f -p 80 -h /www
