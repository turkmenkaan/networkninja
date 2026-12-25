#!/bin/sh
# r1 - the LAN gateway, and the site end of the transit link.
#
#   eth1  10.0.10.1/24   site LAN, behind sw1
#   eth2  10.0.12.1/24   transit toward r2 and the server room
#
# Static routing only. There is one prefix on the far side of the transit link
# and it is not going to move, so a routing protocol here would be ceremony.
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
ip addr add 10.0.10.1/24 dev eth1
ip addr add 10.0.12.1/24 dev eth2

# SOLUTION: the site standard is plain 1500-byte Ethernet end to end. The old
# campus ring and the encapsulation it added were decommissioned; this line
# outlived them, and it silently discarded every full-size frame arriving from
# r2 with no ICMP to explain the loss.
ip link set eth2 mtu 1500

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. It goes before any routing of our own, or there are
# two defaults and the wrong one may win.
ip route del default 2>/dev/null || true

# The server segment lives behind r2.
ip route add 10.0.20.0/24 via 10.0.12.2 dev eth2

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
