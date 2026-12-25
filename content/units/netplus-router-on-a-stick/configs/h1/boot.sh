#!/bin/sh
# h1 - a host in VLAN 10. FULLY CONFIGURED.
#
# h1 knows nothing about VLANs. That is the point: it has an address, a mask,
# and a default route, exactly like every laptop you will ever support. The tag
# is put on and taken off by the switch port it is plugged into, and h1 never
# sees one.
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

# VLAN 10 is 10.0.10.0/24, per the path's addressing convention
# (10.0.<vlan>.0/24, gateway .1, hosts .11 and up).
ip addr add 10.0.10.11/24 dev eth1

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. It has to go BEFORE the real default route is added,
# or h1 can reach h2 through the management network without the trunk or the
# router being involved at all, and the whole lab becomes a lie.
ip route del default 2>/dev/null || true

# The gateway is a subinterface on r1 that does not exist yet. Until the learner
# builds it, this route points at nothing and h1 cannot leave VLAN 10. That
# failure is the opening scene of the lab, not a bug.
ip route add default via 10.0.10.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
