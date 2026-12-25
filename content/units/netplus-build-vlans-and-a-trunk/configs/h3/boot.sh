#!/bin/sh
# h3 - VLAN 10, right side. Fully configured at boot.
#
# The host side of this lab is NOT the exercise. Every host boots with its
# tools, its interface up, its address on, and containerlab's management
# default route deleted. All four hosts are identical apart from their
# address. The only thing standing between h3 and h1 (10.0.10.11) is
# whether you configured the switches correctly.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose ip has no JSON output (ip -j) and
# which has no bridge command at all.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state and bring it up.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# This host's address. Note there is no default route and no router anywhere
# in this lab: everything h3 talks to must be inside 10.0.10.0/24, and
# must be reachable at layer 2. That is the whole point.
ip addr add 10.0.10.13/24 dev eth1

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, traffic that should be failing
# quietly leaves through eth0 instead, and a switch with no VLANs configured
# at all can still look like it works. Deleting it is what makes the lab
# honest. Note this runs AFTER apk, which needs the management path.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
