#!/bin/sh
# sw2 - the right switch (SOLUTION).
#
# The completed configuration for this node. Everything above the SOLUTION
# block is identical to configs/sw2/boot.sh.
#
# Ports on this switch:
#   eth1 -> h3   (access port, VLAN 10)
#   eth2 -> h4   (access port, VLAN 20)
#   eth3 -> sw1  (trunk, VLANs 10 and 20 tagged)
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
# that ignores VLAN tags and a bridge that enforces them.
# TO-CONFIRM: that a container is permitted to create and configure this at all.
ip link add name br0 type bridge vlan_filtering 1
ip link set br0 up

# Enslave the three ports. A switch port holds no IP address of its own.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i master br0
  ip link set eth$i up
done

# Remove the automatic VLAN 1 membership the kernel adds to every new bridge
# port, so this switch starts forwarding nothing and every frame that moves
# below moves because it was put into a VLAN on purpose.
bridge vlan del dev eth1 vid 1
bridge vlan del dev eth2 vid 1
bridge vlan del dev eth3 vid 1

# Management default route: see the note in topology.clab.yml.
ip route del default 2>/dev/null || true

# --- SOLUTION --------------------------------------------------------------
# Access port to h3: VLAN 10. "pvid" tags untagged frames on the way in,
# "untagged" strips the tag on the way out, because h3 speaks no 802.1Q.
bridge vlan add dev eth1 vid 10 pvid untagged

# Access port to h4: VLAN 20. Same shape, different number.
bridge vlan add dev eth2 vid 20 pvid untagged

# Trunk to sw1: both VLANs, tagged, no pvid. Tagged is the default for
# "bridge vlan add", so the absence of "pvid untagged" is what makes this a
# trunk port. With no pvid, an untagged frame arriving here is dropped, which
# is the same as saying this trunk has no native VLAN.
bridge vlan add dev eth3 vid 10
bridge vlan add dev eth3 vid 20

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
