#!/bin/sh
# sw2 - right-hand switch (SOLUTION).
#
# Reference VLAN plan for this switch:
#   eth1  access, VLAN 10 untagged  -> h3
#   eth2  access, VLAN 30 untagged  -> h4
#   eth3  trunk,  VLAN 10 tagged    -> sw1
#
# VLAN 30 appears on exactly one port on exactly one switch. It is never added
# to eth3, so it has no way to leave this switch, which is the whole of its
# isolation. There is nothing else to configure for it.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link add name br0 type bridge
ip link set br0 type bridge vlan_filtering 1 vlan_default_pvid 0

for i in $(seq 1 3); do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i master br0
  ip link set eth$i up
done
ip link set br0 up

ip route del default 2>/dev/null || true

# Access ports.
bridge vlan add dev eth1 vid 10 pvid untagged
bridge vlan add dev eth2 vid 30 pvid untagged

# Trunk to sw1, carrying VLAN 10 and nothing else. Adding `vid 30` here would
# satisfy no requirement and would break one.
bridge vlan add dev eth3 vid 10

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
