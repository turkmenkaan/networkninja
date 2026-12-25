#!/bin/sh
# r2 - the server-side router, and the far end of the transit link.
#
#   eth1  10.0.12.2/24   transit toward r1 and the site
#   eth2  10.0.20.1/24   server segment, gateway for srv
#
# Static routing only, same reasoning as r1: two prefixes, both permanent.
# r2 carries no default route. It is not an internet edge and it has nowhere
# to send a packet it has no route for, so it should say so rather than guess.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils tcpdump jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Without forwarding, a Linux box accepts packets addressed to itself and
# drops everything it was supposed to pass along.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# Bring both lab interfaces up, then address them.
for i in 1 2; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.12.2/24 dev eth1
ip addr add 10.0.20.1/24 dev eth2

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. It goes before any routing of our own.
ip route del default 2>/dev/null || true

# SOLUTION: back toward the site, across the transit link. The site LAN is
# 10.0.10.0/24; the original line read 10.0.1.0/24, so replies to every
# workstation were generated correctly and then dropped here for want of a
# route home.
ip route add 10.0.10.0/24 via 10.0.12.1 dev eth1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
