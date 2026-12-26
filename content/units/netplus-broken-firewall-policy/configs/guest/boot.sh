#!/bin/sh
# guest - a laptop on the guest wifi (fully configured, nothing to do here).
#
# It serves nothing and runs nothing. It exists to answer one question: what
# can an untrusted device on this network actually reach? Everything it does in
# this lab, it does from a shell you open on it.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# `nc` is a busybox builtin and needs no package. curl and jq are here because
# this node runs probes and checks.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq curl \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 192.168.50.11/24 dev eth1

# Containerlab's management default route has to go, and on THIS node it
# matters most of all. Left in place, an untrusted host could reach the data
# tier through the management plane, the two negative objectives would pass or
# fail for a reason that has nothing to do with the firewall, and the security
# finding this lab is built around would be untestable. This runs after apk,
# which needs that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# Everything off this segment goes through the firewall. There is no other way
# out, which is exactly what a guest network is supposed to look like.
ip route add default via 192.168.50.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
