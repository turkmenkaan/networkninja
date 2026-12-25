#!/bin/sh
# srv - the named server. Cabled to svc eth3, on 192.168.53.0/24.
#
# Statically addressed, because servers are. It is the subject of both lookups
# this lab grades: the forward one from the design floor and the reverse one
# from the NOC.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq bind-tools \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.53.20/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Delete it, then route through the lab's router.
ip route del default 2>/dev/null || true
ip route add default via 192.168.53.1 2>/dev/null || true

# Written in place: Docker bind-mounts this file, so truncate and write rather
# than create-and-rename.
printf 'search lab.example\nnameserver 192.168.53.1\n' > /etc/resolv.conf

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
