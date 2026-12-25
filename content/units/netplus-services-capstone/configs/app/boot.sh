#!/bin/sh
# app - the application server, 192.168.71.40/24 (CHALLENGE starting state).
#
# Statically addressed, because that is how this machine was built before
# anyone thought about a services host. It has an address and a way off its
# own segment, and nothing else knows it exists: no name, no reverse record,
# and nothing on the DHCP server reserving its address against being handed
# to somebody else.
#
#   eth1 192.168.71.40/24, default via 192.168.71.1
#
# Its MAC address is assigned by containerlab at deploy time and is different
# on every deploy, which is deliberate: the reservation you write has to be
# based on the address this machine actually has, read at the time you write
# it. Nothing in this lab hardcodes a MAC.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# busybox supplies udhcpc, which is what you need if you want to prove the
# reservation actually works rather than merely existing.
# TO-CONFIRM: package names on alpine:3.22 and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils bind-tools jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.71.40/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. That management network carries a working DNS
# resolver, so leaving this route in place lets name resolution succeed for
# reasons that have nothing to do with the server you are about to build.
ip route del default 2>/dev/null || true
ip route add default via 192.168.71.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
