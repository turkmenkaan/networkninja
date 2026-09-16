#!/bin/sh
# r1 - the router on a stick (SOLUTION).
#
# The completed configuration for this node. Everything above the SOLUTION
# block is identical to the guided starting state in configs/r1/boot.sh.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only moves packets between interfaces when told to. Without this,
# r1 holds a gateway address in each VLAN and still refuses to be a router.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# Bring the trunk interface up. It gets NO address of its own: eth1 carries only
# tagged frames, and an untagged address on it would belong to no VLAN at all.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. r1 needs no default route: both VLANs are directly
# connected to it.
ip route del default 2>/dev/null || true

# SOLUTION: one subinterface per VLAN on the single trunk, each holding the
# gateway address for its VLAN. `link eth1` ties the subinterface to the trunk;
# `id 10` is the 802.1Q VLAN id it claims, strips inbound, and adds outbound.
# TO-CONFIRM: the 8021q module has to be available from the host kernel, since a
# container cannot modprobe it (see topology.clab.yml #5).
ip link add link eth1 name eth1.10 type vlan id 10
ip addr add 10.0.10.1/24 dev eth1.10
ip link set eth1.10 up

ip link add link eth1 name eth1.20 type vlan id 20
ip addr add 10.0.20.1/24 dev eth1.20
ip link set eth1.20 up

# Nothing else is needed. Each address produces a connected route for its own
# /24, so r1 now knows a way into both VLANs and ip_forward lets it carry a
# packet from one to the other. No routing protocol, no static routes: two
# connected routes are the entire control plane of this lab.

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
