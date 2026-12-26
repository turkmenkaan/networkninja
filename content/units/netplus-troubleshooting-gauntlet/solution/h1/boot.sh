#!/bin/sh
# h1 - accounts workstation, desk 4. Cabled to sw1 eth1.
# Site LAN, 10.0.10.11/24, gateway 10.0.10.1.
#
# Every workstation on this floor is built from this same short script: tools,
# one address, one default route, one resolver. Nothing on a desk machine is
# dynamic here, so what a machine has is what somebody typed.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only. busybox `ip` has no JSON output (`ip -j`)
# and busybox has no `dig`, `curl`, `tcpdump` or `traceroute`, so the real
# tools come from packages. TO-CONFIRM: names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils bind-tools curl tcpdump traceroute jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 10.0.10.11/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, off-segment traffic leaves through
# eth0 instead of the site's gateway, and a fault on the real path stops being
# visible at all. Delete it, then install the intended default.
ip route del default 2>/dev/null || true
ip route add default via 10.0.10.1

# SOLUTION: the site resolver is srv at 10.0.20.20, not the gateway. r1 runs
# no name service, so a query sent there was never answered or refused, which
# is why lookups timed out instead of failing.
# The site resolver, and the search domain that lets people type a short name.
# Written in place rather than by rename: Docker bind-mounts /etc/resolv.conf,
# and a rename over a bind mount fails while a truncate-and-append does not.
# TO-CONFIRM on a real deploy.
{ echo "search lab.example"; echo "nameserver 10.0.20.20"; } > /etc/resolv.conf \
  2>/dev/null || echo "WARN: could not write /etc/resolv.conf"

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
