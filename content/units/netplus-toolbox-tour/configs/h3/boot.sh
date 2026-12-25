#!/bin/sh
# h3 - Ops segment host and web server, 10.0.30.0/24 (OBSERVATION LAB: boots fully configured).
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only. busybox `ip` has no JSON output (`ip -j`)
# and busybox has no `ss`, `dig`, `tcpdump` or `traceroute`, so the real
# tools come from packages. TO-CONFIRM: names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils bind-tools tcpdump traceroute curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 10.0.30.11/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, off-segment traffic leaves through
# eth0 instead of the lab's router, which makes gateway and routing faults
# invisible. Delete it, then install the intended default via eth1.
ip route del default 2>/dev/null || true
ip route add default via 10.0.30.1

# Point the resolver at r1, which serves lab.example. Best effort: Docker
# manages /etc/resolv.conf as a bind mount and it may be read-only.
# TO-CONFIRM on a real deploy. The graded checks ask the server explicitly
# (dig @10.0.10.1 ...) so they do not depend on this working.
{ echo "nameserver 10.0.10.1"; echo "search lab.example"; } > /etc/resolv.conf \
  2>/dev/null || echo "WARN: could not write /etc/resolv.conf; use dig @10.0.10.1"

# Guard the page bind before serving it, same reason as above.
if [ ! -f /www/index.html ]; then
  echo "FATAL: /www/index.html is not a regular file. The bind mount did not land."
  exit 1
fi

# busybox httpd serves /www on TCP 80, in the foreground (-f) so it is PID 1.
# This gives the tour a real listening socket to find with `ss` and a real
# request to capture with `tcpdump`. TO-CONFIRM: busybox httpd flags on
# alpine:3.22.
exec httpd -f -p 80 -h /www
