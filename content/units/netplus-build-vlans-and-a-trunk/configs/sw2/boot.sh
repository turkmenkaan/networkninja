#!/bin/sh
# sw2 - the right switch (GUIDED starting state).
#
# What is pre-staged: the tools, a VLAN-filtering Linux bridge called br0, all
# three ports enslaved to it and up, and the kernel's automatic VLAN 1
# membership removed (see the long note below).
# What is yours: which VLAN each port belongs to, and how.
#
# This container IS the switch. There is no containerlab "bridge" kind here on
# purpose: that kind wants a bridge that already exists on your host, and this
# lab has to come up in one command.
#
# Ports on this switch:
#   eth1 -> h3   (access port)
#   eth2 -> h4   (access port)
#   eth3 -> sw1  (the trunk)
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, which has no "bridge" command at all and
# whose "ip" has no JSON output (ip -j). tcpdump is here for the capture step
# in the lab; nothing in tasks.yaml grades it.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 jq tcpdump \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# The switch itself. vlan_filtering 1 is the entire difference between a bridge
# that ignores VLAN tags and a bridge that enforces them: with it off, br0
# floods every frame to every port and your two VLANs are one broadcast domain
# wearing two subnet numbers.
# TO-CONFIRM: that a container is permitted to create and configure this at all.
ip link add name br0 type bridge vlan_filtering 1
ip link set br0 up

# Enslave the three ports. A switch port holds no IP address of its own, so
# flush anything containerlab may have left there.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i master br0
  ip link set eth$i up
done

# --- VLAN 1, and why it is already gone -----------------------------------
# The kernel gives a new bridge a default pvid of 1, so the moment a port is
# enslaved it becomes an untagged member of VLAN 1. That is not a Linux quirk:
# it is exactly what a factory-fresh managed switch does, and it is why "VLAN 1
# hygiene" is a phrase at all. Every port in VLAN 1 untagged means every port
# is in one broadcast domain, which is a switch with no VLANs.
#
# These three lines remove it, before you have configured anything. That is
# deliberate: it means this switch starts forwarding NOTHING, so nothing in
# this lab can pass by accident and every frame that moves later moves because
# you put it in a VLAN. Comment them out and redeploy if you want to see the
# flat, everything-talks-to-everything starting point for yourself.
bridge vlan del dev eth1 vid 1
bridge vlan del dev eth2 vid 1
bridge vlan del dev eth3 vid 1
# br0's own entry (the bridge's host-side port) is left alone; it carries no
# traffic in this lab.

# Management default route: see the note in topology.clab.yml. This runs after
# apk, which needs the management path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# TODO: put the three ports into their VLANs. h3 is in VLAN 10 and h4 is in
# VLAN 20 (check their addresses if you are not sure), and sw1 has h1 in VLAN
# 10 and h4 in VLAN 20 waiting on the far end of eth3.
#
#   1. eth1 is an ACCESS port. An access port belongs to exactly one VLAN:
#      untagged frames arriving on it belong to that VLAN (that is "pvid"), and
#      frames leaving it have their tag stripped (that is "untagged"), because
#      h3 is an ordinary host that knows nothing about 802.1Q.
#        bridge vlan add dev eth1 vid <vlan> pvid untagged
#
#   2. eth2 is an ACCESS port too. Same shape, different number.
#
#   3. eth3 is the TRUNK to sw1. It carries BOTH VLANs, tagged, with no pvid.
#      The tag is the only thing that lets one wire serve two broadcast
#      domains, so on a trunk the tag stays on:
#        bridge vlan add dev eth3 vid <vlan>
#        bridge vlan add dev eth3 vid <other-vlan>
#
#   Check your work with:  bridge vlan show
#
# You can do all of this live instead, without redeploying:
#   docker exec -it clab-netplus-build-vlans-and-a-trunk-sw2 \
#     bridge vlan add dev eth1 vid <vlan> pvid untagged

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
