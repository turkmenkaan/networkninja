#!/bin/sh
# sw1 - the floor's access switch, comms cabinet by the stairs.
#
# Port map (physical):
#   eth1  access  -> h1, accounts desk 4
#   eth2  access  -> h2, accounts desk 5
#   eth3  uplink  -> r1 eth1, the LAN gateway
#
# This is a plain learning bridge: one broadcast domain, no VLANs on this
# floor, no addresses on any switched port. The switch is transparent, which
# is exactly what makes it worth checking rather than assuming.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# busybox has no `bridge` command at all, and no `-j` JSON output on `ip`.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils tcpdump jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link add name br0 type bridge \
  || { echo "FATAL: could not create the bridge"; exit 1; }
ip link set br0 up

# Enslave every switched port. These are Layer 2 ports: no addresses on them.
for p in eth1 eth2 eth3; do
  ip link set $p down
  ip addr flush dev $p
  ip link set $p master br0
  ip link set $p up
done

# SOLUTION: desk 5's access port is IN SERVICE. The floor work signed off and
# nobody put the port back, which left a correctly configured workstation
# attached to nothing.
ip link set eth2 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. A switch has no business routing anything here.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
