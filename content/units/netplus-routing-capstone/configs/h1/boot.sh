#!/bin/sh
# h1 - SITE A host and web server, 192.168.10.11/24 (boots fully configured).
#
# The hosts are not the exercise. They boot complete so that the spec has
# fixed endpoints to be written against: every address below is a value the
# routers must be made to reach, not a value the learner chooses.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only. busybox `ip` has no JSON output (`ip -j`),
# so the real tools come from packages. TO-CONFIRM: package names and the
# boot-time CDN dependency.
apk add --no-cache iproute2 iputils curl jq busybox-extras \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.10.11/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, off-segment traffic leaves through
# eth0 instead of the lab's routers, which makes missing routes and missing
# translation invisible. Delete it, then install the intended default via the
# site gateway.
ip route del default 2>/dev/null || true
ip route add default via 192.168.10.1

# Guard the page bind before serving it, same reason as above.
if [ ! -f /www/index.html ]; then
  echo "FATAL: /www/index.html is not a regular file. The bind mount did not land."
  exit 1
fi

# busybox httpd serves /www on TCP 80, in the foreground (-f) so it is PID 1.
# This is the thing the port-forward objective has to reach from outside.
# TO-CONFIRM: busybox httpd flags on alpine:3.22.
exec httpd -f -p 80 -h /www
