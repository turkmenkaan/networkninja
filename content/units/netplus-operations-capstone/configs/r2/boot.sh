#!/bin/sh
# r2 - SITE B edge router (CHALLENGE starting state: addressing only).
#
# Three addressed interfaces, forwarding on, management default route gone,
# two service packages installed and neither of them configured or started.
# There is no tunnel on this router, no route to anything in Site A, no
# /etc/snmp/snmpd.conf, and no sshd. All of that is the exercise.
#
#   eth1 203.0.113.2/24     point to point to r1, across the untrusted middle
#   eth2 192.168.20.1/24    Site B management LAN, the collector lives here
#   eth3 192.168.21.1/24    Site B jump-host segment
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# Same toolbox as r1, deliberately: the packaging tells you nothing about
# which router plays which role.
# TO-CONFIRM: package names on alpine:3.22. `openssh` has no precedent in
# this repo at all.
apk add --no-cache iproute2 iputils net-snmp net-snmp-tools openssh curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 203.0.113.2/24 dev eth1
ip addr add 192.168.20.1/24 dev eth2
ip addr add 192.168.21.1/24 dev eth3

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it is what makes this exercise real: the
# only path between the two sites is the one you build.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits. Nothing else
# runs on this node yet.
exec tail -f /dev/null
