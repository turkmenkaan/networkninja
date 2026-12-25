#!/bin/sh
# sw1 - left-hand switch (CHALLENGE starting state: no VLAN configuration).
#
# What this script does: installs tools, creates a VLAN-filtering bridge, and
# enslaves eth1..eth4 to it with every port up.
#
# What it deliberately does not do: put a single port into a single VLAN. There
# is no access port here, no trunk, and no PVID. Every VLAN decision on this
# switch is yours, including which ports should not be carrying a given VLAN
# at all.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# The bridge is the switch. vlan_filtering 1 turns it from a dumb hub into an
# 802.1Q switch: from here on a frame only leaves a port that is a member of
# that frame's VLAN.
#
# vlan_default_pvid 0 is what makes this a genuine blank slate. At the kernel
# default of 1, every port enslaved below would silently join VLAN 1 untagged,
# the switch would forward everything to everything, and you would be handed a
# working flat network to un-build. At 0, no port has any VLAN membership and
# this switch forwards nothing at all until you say otherwise.
#
# TO-CONFIRM: that the iproute2 build in alpine:3.22 accepts vlan_filtering and
# vlan_default_pvid on `ip link set ... type bridge`, that a container netns is
# permitted to enable VLAN filtering at all, and that ports enslaved after this
# line really come up with an empty `bridge vlan show`.
ip link add name br0 type bridge
ip link set br0 type bridge vlan_filtering 1 vlan_default_pvid 0

for i in 1 2 3 4; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i master br0
  ip link set eth$i up
done
ip link set br0 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. eth0 is not enslaved to the bridge and must not be:
# it is the management interface, not a switch port.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
