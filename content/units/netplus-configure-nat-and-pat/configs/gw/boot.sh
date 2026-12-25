#!/bin/sh
# gw - the NAT gateway (GUIDED starting state).
#
# What is pre-staged: the tools, IP forwarding, all three interfaces addressed,
# and the management default route removed.
# What is yours: the entire nftables ruleset. gw boots as a plain router, which
# in this topology means a router that cannot help anybody, because the outside
# world has no route back to the private addresses it would be forwarding.
#
#   eth1  192.168.10.1/24   INSIDE, faces h1  (192.168.10.11)
#   eth2  192.168.20.1/24   INSIDE, faces www (192.168.20.20)
#   eth3  203.0.113.1/24    OUTSIDE, faces net (203.0.113.10)
#
# eth3's address is the one public address this whole site gets to use. Every
# translation you write below is about squeezing two private subnets behind it.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only. nftables is the firewall and NAT engine,
# conntrack-tools reads the connection tracking table that NAT is built on, and
# busybox `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq nftables conntrack-tools curl \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only moves packets between interfaces when told to. Without this,
# gw is three separate hosts wearing a trenchcoat, and no ruleset can save it.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# Reset all three interfaces to a known state, then address them.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 192.168.10.1/24 dev eth1    # inside, h1's gateway
ip addr add 192.168.20.1/24 dev eth2    # inside, www's gateway
ip addr add 203.0.113.1/24 dev eth3     # outside, the one public address

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, inside traffic can leave through eth0
# and get answered without gw translating anything, which would make a lab
# about translation pass with no translation in it. This runs after apk, which
# needs that path to reach the Alpine CDN.
#
# gw needs no default route of its own: all three networks in this lab are
# directly connected to it.
ip route del default 2>/dev/null || true

# ==========================================================================
# TODO 1: many private addresses, one public address (PAT).
#
# nftables has no NAT table until you make one. Create the table, give it a
# chain that hooks the kernel's postrouting point (the last moment before a
# packet leaves, which is where the source address is rewritten), and add one
# rule: anything on its way OUT of the outside interface gets masqueraded.
#
#   nft add table ip nat
#   nft 'add chain ip nat postrouting { type nat hook postrouting priority srcnat ; policy accept ; }'
#   nft add rule ip nat postrouting oifname "eth3" masquerade
#
# `masquerade` is source NAT that takes its address from whatever the outgoing
# interface currently holds, which is exactly what a gateway with a dynamic
# public address needs. It also rewrites source PORTS as needed, which is the
# part the exam calls PAT or NAT overload.
#
# Match on `oifname "eth3"`, the OUTSIDE interface, not on the inside source
# address. Then both 192.168.10.0/24 and 192.168.20.0/24 are covered, and
# traffic between the two inside subnets is left alone, which is correct:
# inside-to-inside is routing, not translation.
#
# TO-CONFIRM: if `priority srcnat` is not accepted by this nftables build, the
# numeric equivalent is `priority 100` (and `priority -100` for dstnat below).
# ==========================================================================

# ==========================================================================
# TODO 2: one port back in (destination NAT, a port forward).
#
# Do this one only AFTER the outbound half works and you have read the
# translation table. It hooks prerouting instead, the first moment after a
# packet arrives, which is where the DESTINATION address is rewritten:
#
#   nft 'add chain ip nat prerouting { type nat hook prerouting priority dstnat ; policy accept ; }'
#   nft add rule ip nat prerouting iifname "eth3" tcp dport 8080 dnat to 192.168.20.20:80
#
# Read that rule as a sentence: TCP arriving on the outside interface for port
# 8080 is really for www on port 80. The port numbers deliberately differ, so
# you can see that the destination port is being rewritten too.
#
# Note what this rule does NOT need: any route into 192.168.20.0/24 on net, and
# any change on www. The whole trick happens on gw.
# ==========================================================================

# You can add all of the above live instead, without redeploying:
#   docker exec -it clab-netplus-configure-nat-and-pat-gw nft add table ip nat
#
# Live rules do not survive `containerlab destroy`. To keep them, paste them
# into the TODO sections above and redeploy.

# PID 1 has to stay in the foreground or the container exits. `nft` applies
# rules and returns, so it cannot be the foreground process here.
exec tail -f /dev/null
