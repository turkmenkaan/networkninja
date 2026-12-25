#!/bin/sh
# h1 - the inside client (fully configured, nothing to do here).
#
# h1 is an ordinary private host: one address out of 192.168.10.0/24, one
# default route at the gateway, and no idea that translation exists. That
# ignorance is the point of NAT. h1 never learns what address the outside
# world sees, and it never has to.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# curl is here because two steps of the lab fetch a page from the outside.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq curl \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 192.168.10.11/24 dev eth1

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, h1 can reach things WITHOUT the
# gateway translating anything, and this lab would grade a network that is not
# the one it is teaching. This runs after apk, which needs that path to reach
# the Alpine CDN.
ip route del default 2>/dev/null || true

# The only way out of 192.168.10.0/24 is the gateway. Everything h1 sends to
# the world leaves through here, and gw decides what happens to it next.
ip route add default via 192.168.10.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
