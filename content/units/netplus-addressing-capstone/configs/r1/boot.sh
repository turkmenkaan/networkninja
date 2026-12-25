#!/bin/sh
# r1 - site router (CHALLENGE starting state: no addressing).
#
# Interfaces up, forwarding on, management default route removed. There are no
# addresses on this router and no plan in this directory. Both are your job.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Forward between segments, so that routing is a question of addressing and not
# of a missing sysctl.
sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3 4; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it is what makes this exercise real: the
# only path between segments is the one you build.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
