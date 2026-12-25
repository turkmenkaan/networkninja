#!/bin/sh
# r1 - the router on a stick (GUIDED starting state).
#
# What is pre-staged: the tools, IPv4 forwarding, eth1 up, and the management
# default route removed.
# What is yours: one VLAN subinterface per VLAN, and a gateway address on each.
#
# Note what r1 does NOT have: a second physical link. It has one wire to the
# switch, and that wire is a trunk. Two broadcast domains, one cable.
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
# r1 holds a gateway address in each VLAN and still refuses to be a router:
# every ping to its own address answers, and nothing crosses.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# Bring the trunk interface up. It gets NO address of its own: eth1 carries only
# tagged frames, and an untagged address on it would belong to no VLAN at all.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, inter-VLAN traffic can leave through
# eth0 and the lab appears to work before you have configured anything.
# r1 needs no default route: both VLANs are directly connected to it.
ip route del default 2>/dev/null || true

# TODO: build one subinterface per VLAN on the trunk, and give each one the
# gateway address for its VLAN. Two lines of setup and one address per VLAN:
#
#   VLAN 10 -> 10.0.10.1/24
#     ip link add link eth1 name eth1.10 type vlan id 10
#     ip addr add 10.0.10.1/24 dev eth1.10
#     ip link set eth1.10 up
#
#   VLAN 20 -> 10.0.20.1/24
#     ip link add link eth1 name eth1.20 type vlan id 20
#     ip addr add 10.0.20.1/24 dev eth1.20
#     ip link set eth1.20 up
#
# `link eth1` is the part that matters: the subinterface has no wire of its own.
# It is a filter on eth1 that claims frames tagged with its VLAN id, strips the
# tag on the way in, and re-applies it on the way out.
#
# You can add these live instead, without redeploying:
#   docker exec -it clab-netplus-router-on-a-stick-r1 \
#     ip link add link eth1 name eth1.10 type vlan id 10

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
