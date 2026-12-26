#!/bin/sh
# sw1 - access switch, ground floor comms cabinet.
#
# Port map (physical):
#   eth1  access port  -> h1
#   eth2  uplink       -> sw2 eth2
#   eth3  uplink       -> sw2 eth3   (second uplink cable, for redundancy)
#
# One flat broadcast domain on this floor: 10.0.10.0/24, no VLANs. The switch is
# a plain Linux bridge, so every enslaved port is a Layer 2 port and carries no
# address of its own; the only addresses in this building belong to the
# workstations.
#
# Spanning tree is ON here (stp_state 1). Two cables run between sw1 and sw2, so
# there is a physical loop between the two switches, and spanning tree is the
# only thing that turns a loop into redundancy instead of an outage: it elects a
# root bridge, then blocks the port that would complete the circle and keeps it
# blocked until the surviving path fails.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing bind
# source as an empty DIRECTORY and the node would otherwise boot on defaults
# with nothing in the logs.

apk add --no-cache iproute2 iputils tcpdump jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link add name br0 type bridge stp_state 1 \
  || { echo "FATAL: could not create the bridge"; exit 1; }
ip link set br0 up

# Do not let the root election fall out of whichever switch happens to have the
# lowest MAC address. Bridge ID is priority first, MAC second, so the priority
# is the half you control. This box is the intended root bridge, and the
# number is set here rather than discovered by accident. Lower wins.
ip link set dev br0 type bridge priority 4096 \
  || echo "WARN: could not set the bridge priority; spanning tree still runs on the default 32768"

# Enslave every switched port. These are Layer 2 ports: no addresses on them.
for p in eth1 eth2 eth3; do
  ip link set $p down
  ip addr flush dev $p
  ip link set $p master br0
  ip link set $p up
done

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. A switch has no business routing anything here.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
