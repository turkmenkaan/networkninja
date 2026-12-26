#!/bin/sh
# sw1 - the switch. FULLY CONFIGURED, on purpose.
#
# You built this in the previous lab (netplus-build-vlans-and-a-trunk). This
# lab is about the router, so the switch arrives finished: two access ports in
# two different VLANs, and one trunk carrying both of them tagged. Read it
# anyway, because every fault you will meet in netplus-broken-vlan-trunk is a
# one-line change to this file.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`) and
# which has no `bridge` command at all. tcpdump is here for the capture step:
# it teaches in this lab and grades nothing.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq tcpdump \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# The bridge IS the switch. `vlan_filtering 1` is what makes it an 802.1Q
# switch rather than a dumb hub that forwards every frame everywhere: with it
# off, the VLAN configuration below is accepted and then ignored.
# It is set at creation time, BEFORE any port is enslaved, because a port
# inherits its default VLAN membership at the moment it joins.
# TO-CONFIRM: vlan_filtering inside a container node (topology.clab.yml #4).
ip link add name br0 type bridge vlan_filtering 1
ip link set br0 up

# Enslave the three ports. A switch port holds no IP address of its own, so
# each one is flushed first: an address here would turn sw1 into a host on the
# segment, which is not what a switch is.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i master br0
  ip link set eth$i up
done

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, traffic that should be crossing the
# trunk can leave through eth0 instead, and the lab lies to you.
ip route del default 2>/dev/null || true

# --- Access ports -----------------------------------------------------------
# `pvid untagged` is the definition of an access port: a frame arriving with no
# tag is assigned this VLAN on the way in, and the tag is stripped again on the
# way out. h1 and h2 never see an 802.1Q header and do not know VLANs exist.
#
# vid 1 is deleted on every port. Enslaving a port to a vlan_filtering bridge
# installs `vid 1 pvid untagged` by default, and leaving it there means a VLAN
# mistake can still quietly work over VLAN 1, which teaches the wrong lesson.
# TO-CONFIRM: that the default entry exists and that deleting it succeeds.
bridge vlan add dev eth1 vid 10 pvid untagged   # h1 -> VLAN 10
bridge vlan del dev eth1 vid 1 2>/dev/null || true

bridge vlan add dev eth2 vid 20 pvid untagged   # h2 -> VLAN 20
bridge vlan del dev eth2 vid 1 2>/dev/null || true

# --- Trunk port -------------------------------------------------------------
# No `pvid`, no `untagged`: both VLANs cross this link CARRYING their tag, which
# is the only way one wire can serve two broadcast domains. This is the stick in
# "router on a stick". If a VLAN is missing here, that VLAN simply has no router.
bridge vlan add dev eth3 vid 10                 # trunk -> r1, tagged
bridge vlan add dev eth3 vid 20                 # trunk -> r1, tagged
bridge vlan del dev eth3 vid 1 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
