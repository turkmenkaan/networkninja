#!/bin/sh
# r1 - SITE A edge router (CHALLENGE starting state: addressing only).
#
# Three addressed interfaces, forwarding on, management default route gone,
# two service packages installed and neither of them configured or started.
# There is no tunnel on this router, no route to anything in Site B, no
# /etc/snmp/snmpd.conf, and no sshd. All of that is the exercise.
#
#   eth1 192.168.10.1/24    Site A LAN, h1 lives here
#   eth2 203.0.113.1/24     point to point to r2, across the untrusted middle
#   eth3 198.51.100.1/24    the untrusted vantage point, outside lives here
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# iproute2 for `ip -j` and for the tunnel device types busybox `ip` does not
# know about. net-snmp is the agent, net-snmp-tools the client tools, openssh
# the SSH server and client. jq is here because a verification check runs on
# this node.
# TO-CONFIRM: package names on alpine:3.22. `net-snmp` and `net-snmp-tools`
# are the only two with precedent in this repo; `openssh` has none.
apk add --no-cache iproute2 iputils net-snmp net-snmp-tools openssh curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Forward between interfaces, so that reachability is a question of routes
# and tunnels rather than of a missing sysctl.
sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 192.168.10.1/24 dev eth1
ip addr add 203.0.113.1/24 dev eth2
ip addr add 198.51.100.1/24 dev eth3

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it is what makes this exercise real: the
# only path between the two sites is the one you build.
ip route del default 2>/dev/null || true

# PID 1 has to stay in the foreground or the container exits. Nothing else
# runs on this node yet.
exec tail -f /dev/null
