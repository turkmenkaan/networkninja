#!/bin/sh
# sw1 - left-hand switch (SOLUTION).
#
# Reference VLAN plan for this switch:
#   eth1  access, VLAN 10 untagged   -> h1
#   eth2  access, VLAN 20 untagged   -> h2
#   eth3  trunk,  VLAN 10 tagged     -> sw2   (VLAN 10 is the only VLAN that
#                                              spans both switches)
#   eth4  trunk,  VLAN 10 + 20 tagged -> r1   (the only two routed VLANs)
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link add name br0 type bridge
ip link set br0 type bridge vlan_filtering 1 vlan_default_pvid 0

for i in $(seq 1 4); do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i master br0
  ip link set eth$i up
done
ip link set br0 up

ip route del default 2>/dev/null || true

# Access ports. `pvid untagged` is the pair that makes a port an access port:
# pvid assigns this VLAN to frames arriving with no tag, untagged strips the
# tag on the way out, so the host never sees 802.1Q at all.
bridge vlan add dev eth1 vid 10 pvid untagged
bridge vlan add dev eth2 vid 20 pvid untagged

# Trunk to sw2. VLAN 10 only: it is the one VLAN with members on both
# switches. No pvid and no untagged, so this port both sends and expects tags.
bridge vlan add dev eth3 vid 10

# Trunk to r1. The two VLANs that are routed, and only those.
bridge vlan add dev eth4 vid 10
bridge vlan add dev eth4 vid 20

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
