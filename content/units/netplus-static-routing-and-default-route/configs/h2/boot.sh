#!/bin/sh
# h2 - the LAN B host (fully configured, nothing here is yours).
#
# Complete on purpose, exactly like h1: a failed ping in this lab is always a
# missing or wrong route on a router, never a mistyped host address.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state and bring it up.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# Containerlab's management default route has to go. See the note in
# configs/h1/boot.sh: in a routing lab it can fake success everywhere.
ip route del default 2>/dev/null || true

# LAN B. The default route points at r3's eth2, this segment's gateway.
ip addr add 10.0.30.11/24 dev eth1
ip route add default via 10.0.30.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
