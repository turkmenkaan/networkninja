#!/bin/sh
# r1 - the router (CHALLENGE starting state: addressing only).
#
# Four interfaces addressed and up, forwarding on, management default route
# gone. There is no service configuration on this node of any kind. Whether
# this router needs to run anything at all, and if so what, is the question
# the lab is asking.
#
#   eth1 192.168.60.1/24   services segment, svc lives here
#   eth2 192.168.61.1/24   client segment A, h1 lives here
#   eth3 192.168.70.1/24   client segment B, h2 lives here
#   eth4 192.168.71.1/24   server segment, app lives here
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# dnsmasq is installed on every node that could plausibly need it, so that
# the package list tells you nothing about the intended design.
# TO-CONFIRM: package names on alpine:3.22 and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils bind-tools jq dnsmasq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only forwards between interfaces when told to. Without this, r1
# is four separate hosts wearing a trenchcoat.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3 4; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 192.168.60.1/24 dev eth1
ip addr add 192.168.61.1/24 dev eth2
ip addr add 192.168.70.1/24 dev eth3
ip addr add 192.168.71.1/24 dev eth4

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. That management network carries a working DNS
# resolver, so leaving this route in place lets name resolution succeed for
# reasons that have nothing to do with the server you are about to build.
# r1 needs no default route: every segment is directly connected to it.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
