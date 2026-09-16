#!/bin/sh
# srv - the named server (fully configured, nothing here is yours).
#
# This is the host that DNS points at, and it is STATIC on purpose:
#
#   eth1  192.168.53.20/24   default route via 192.168.53.1 (svc)
#
# There is no DHCP on this segment at all. A machine that other machines find
# by name should not be renegotiating its address every few minutes, so it
# gets a fixed one. (The other way to pin an address is a reservation, which
# is what h2 demonstrates: same outcome, but the DHCP server stays the single
# place addresses are decided.)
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

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Deleted AFTER apk add, which needs it.
ip route del default 2>/dev/null || true

# The address DNS will hand out for srv.lab.example, and the way back to the
# client segments, which is through svc.
ip addr add 192.168.53.20/24 dev eth1
ip route add default via 192.168.53.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
