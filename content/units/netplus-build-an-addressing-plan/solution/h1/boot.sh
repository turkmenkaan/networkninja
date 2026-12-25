#!/bin/sh
# h1 - Sales, the dual-stack segment (SOLUTION).
# The completed configuration for this node, applied from the reference VLSM
# plan in solution/solution.mdx.
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state and bring it up. It has no address yet.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, off-segment traffic leaves through
# eth0 instead of this lab's router, and a wrong mask or a missing default
# route still appears to work. Deleting it is what makes the lab honest.
ip route del default 2>/dev/null || true

# Accept router advertisements on eth1, so the IPv6 half of this lab can work.
# A host that does not forward accepts RAs by default; this is explicit so the
# behaviour does not depend on the image. TO-CONFIRM in a container.
sysctl -w net.ipv6.conf.eth1.accept_ra=1

# SOLUTION: addressed from the VLSM plan.
ip addr add 10.0.0.62/26 dev eth1
ip route add default via 10.0.0.1

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
