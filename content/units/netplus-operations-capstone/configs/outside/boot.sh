#!/bin/sh
# outside - the untrusted vantage point, 198.51.100.10/24 (boots complete).
#
# This node exists to be told no. It sits on a segment directly attached to
# r1, exactly where a hostile host on an untrusted network sits in real life:
# one hop from your edge router, with a clear shot at whatever that router is
# willing to answer on the interface facing it.
#
# Its most important property is what it does NOT have: any route into either
# site. After the management default route is deleted it holds exactly one
# route, for its own connected 198.51.100.0/24, and nothing else.
#
# DO NOT add routes here to "make something work". The spec is written on the
# assumption that this node cannot route into the sites, and the negative
# objective is written on the assumption that it will try anyway.
#
# Note what that does and does not prove. Anything this node cannot REACH is
# refused by the topology, not by the configuration. The one address it can
# always reach, with no routes at all, is r1's own 198.51.100.1, because that
# is on its own wire. That address is the honest test.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# openssh supplies the `ssh` client this node probes with. jq is here because
# a verification check runs on this node.
# TO-CONFIRM: package names on alpine:3.22. `openssh` (which carries both the
# client and the server) has no precedent in this repo; the narrower
# `openssh-client` may or may not be the better name.
apk add --no-cache iproute2 iputils openssh curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip addr add 198.51.100.10/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Removing it leaves this node with exactly one
# connected route and no default. That is the design, and it is the whole
# reason this node is here.
ip route del default 2>/dev/null || true

# No logging from this node. It is not ours, it has no path to the collector,
# and a device you do not trust is not a device you let write to your logs.
exec tail -f /dev/null
