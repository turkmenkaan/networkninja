#!/bin/sh
# h4 - VLAN 30 guest host (CHALLENGE starting state: addressing only).
#
# h4 has an address and NO default route, and that is not an oversight. VLAN 30
# is specified as isolated, an isolated VLAN has no gateway, and a host with no
# gateway has nowhere to point a default route. If you find yourself wanting to
# add one here, re-read the spec: the requirement is that this host reaches
# nothing outside its own VLAN.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 10.0.30.14/24 dev eth1

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it matters more here than anywhere else in
# this lab: an isolated host that still has a management default route is not
# isolated, it is just pointed somewhere you were not looking.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
