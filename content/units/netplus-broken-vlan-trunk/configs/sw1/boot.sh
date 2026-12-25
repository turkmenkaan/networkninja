#!/bin/sh
# sw1 - access switch, floor 1 comms cabinet.
#
# Port map (physical):
#   eth1  access port  -> h1
#   eth2  access port  -> h2
#   eth3  trunk        -> sw2 eth3
#
# The switch is a VLAN-filtering Linux bridge. `vlan_default_pvid 0` stops the
# kernel from dropping every newly enslaved port into VLAN 1, so the membership
# configured below is the complete story and `bridge vlan show` reads back as
# the port map rather than as the port map plus VLAN 1 everywhere.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils tcpdump jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link add name br0 type bridge vlan_filtering 1 vlan_default_pvid 0 \
  || { echo "FATAL: could not create a VLAN-filtering bridge"; exit 1; }
ip link set br0 up

# Enslave every switched port. These are Layer 2 ports: no addresses on them.
for p in eth1 eth2 eth3; do
  ip link set $p down
  ip addr flush dev $p
  ip link set $p master br0
  ip link set $p up
done

# Access ports: untagged in, untagged out, one VLAN each.
bridge vlan add dev eth1 vid 10 pvid untagged
bridge vlan add dev eth2 vid 20 pvid untagged

# Trunk to sw2: tagged, carrying every VLAN that exists on this floor.
bridge vlan add dev eth3 vid 10
bridge vlan add dev eth3 vid 20

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. A switch has no business routing anything here.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
