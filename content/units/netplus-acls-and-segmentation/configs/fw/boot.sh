#!/bin/sh
# fw - the filtering gateway (GUIDED starting state).
#
# What is pre-staged: the tools, IP forwarding, all three interfaces addressed,
# and the management default route removed.
# What is yours: the entire nftables ruleset.
#
#   eth1  192.168.10.1/24   TRUSTED LAN,      faces h1  (192.168.10.11)
#   eth2  192.168.20.1/24   SCREENED SUBNET,  faces web (192.168.20.20)
#   eth3  203.0.113.1/24    UNTRUSTED OUTSIDE, faces net (203.0.113.10)
#
# READ THIS BEFORE YOU START. fw boots as a plain router with an EMPTY
# ruleset, and routing already works in every direction, including directions
# that should horrify you. The screened subnet can reach the trusted LAN. The
# outside can reach the trusted LAN. Nothing is stopping any of it, because an
# empty firewall is not a firewall. Confirming that is step 1 of the lab.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only. nftables is the firewall engine,
# conntrack-tools reads the connection tracking table that the stateful rule
# leans on, and busybox `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq nftables conntrack-tools curl \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only moves packets between interfaces when told to. Without this,
# fw is three separate hosts wearing a trenchcoat, every probe in the lab fails
# for the wrong reason, and no ruleset can tell you anything.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# Reset all three interfaces to a known state, then address them.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 192.168.10.1/24 dev eth1    # trusted LAN gateway
ip addr add 192.168.20.1/24 dev eth2    # screened subnet gateway
ip addr add 203.0.113.1/24 dev eth3     # outside

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. It goes for the same reason it goes in every lab in
# this path. This runs after apk, which needs that path to reach the Alpine CDN.
#
# fw needs no default route of its own: all three networks are directly
# connected to it.
ip route del default 2>/dev/null || true

# ==========================================================================
# TODO 1: the base chain, and the implicit deny made literal.
#
# nftables has no filter table until you make one. Create the table, then hang
# a chain on the kernel's FORWARD hook, which is the one that sees traffic
# passing THROUGH this box between two interfaces (as opposed to traffic
# addressed to fw itself, which is the input hook and is not filtered here):
#
#   nft add table ip filter
#   nft 'add chain ip filter forward { type filter hook forward priority filter ; policy drop ; }'
#
# `policy drop` is the implicit deny every ACL ends with, except here it is not
# implicit: it is the chain's stated default, applied to any packet that
# reaches the bottom without matching an accept. Run it and everything stops,
# including things that were working a second ago. That is correct. A firewall
# starts by denying everything and you permit your way back out.
#
# DROP, not REJECT. A dropped packet is answered with silence, so a probe hangs
# until it times out. A rejected one gets an ICMP or TCP RST back and fails
# immediately. Always pass a timeout to your probes here (`curl -m 5`) or the
# lab will look frozen when it is working exactly as told.
#
# TO-CONFIRM: if `priority filter` is rejected by this nftables build, the
# numeric equivalent is `priority 0`.
# ==========================================================================

# ==========================================================================
# TODO 2: the permits, one at a time, testing after each.
#
# The policy in words:
#   1. The trusted LAN may reach the screened subnet's web server on TCP 80.
#   2. The trusted LAN may reach the outside.
#   3. The outside may reach the screened subnet's web server on TCP 80, and
#      nothing else.
#
#   nft add rule ip filter forward iifname "eth1" oifname "eth2" ip daddr 192.168.20.20 tcp dport 80 accept
#   nft add rule ip filter forward iifname "eth1" oifname "eth3" accept
#   nft add rule ip filter forward iifname "eth3" oifname "eth2" ip daddr 192.168.20.20 tcp dport 80 accept
#
# Read the first one as a sentence: traffic arriving on the trusted interface,
# leaving toward the screened subnet, addressed to that one server, on that one
# port, is allowed. Everything in that sentence narrows it. Dropping the
# `tcp dport 80` would publish every port the server has; dropping the
# `ip daddr` would publish every host in the zone.
#
# Add rule 1, then test it, BEFORE adding rule 2. The test is supposed to fail
# in an interesting way, and if you have already typed TODO 3 you will miss it.
# ==========================================================================

# ==========================================================================
# TODO 3: the stateful return rule, which is the point of the whole lab.
#
# After TODO 2 you will find that a permitted request goes out and then hangs.
# The request matched your accept. The REPLY did not: it arrives on eth2 and
# leaves on eth1, which no rule describes, so `policy drop` eats it.
#
# The tempting fix is a mirror-image permit for every flow you allowed, which
# doubles your ruleset and quietly opens the screened subnet toward the trusted
# LAN for anything sourced from port 80. Do not do that. Do this instead:
#
#   nft insert rule ip filter forward ct state established,related accept
#
# `insert` rather than `add` puts it at the TOP of the chain, which is where it
# belongs: it is the most frequently matched rule in any real firewall, and
# putting it first means the rest of the chain only ever sees NEW connections.
#
# One rule, every direction, permanently. It permits a packet because it belongs
# to a conversation the firewall already decided to allow, not because someone
# wrote a rule describing it. `related` covers the associated traffic, such as
# the ICMP errors that make path MTU discovery work.
#
# Note what it does NOT do: it never lets anybody START a conversation. That is
# the whole reason rule 4 below can exist at all.
# ==========================================================================

# ==========================================================================
# TODO 4: the segmentation deny, and the reason this zone model exists.
#
#   4. The screened subnet may NOT initiate anything into the trusted LAN.
#
#   nft add rule ip filter forward iifname "eth2" oifname "eth1" drop
#
# `add` appends, so this lands at the BOTTOM, below the ct rule. That ordering
# is not a detail, it is the rule working at all: put this drop ABOVE the ct
# rule and it eats the web server's replies to the trusted LAN, and the page
# you just permitted stops loading. Rule order is evaluated top to bottom and
# the first terminal match wins.
#
# You will notice this rule changes nothing: `policy drop` already denied it.
# Write it anyway. A deny you can point at is a deny you can audit, log
# (`... drop` becomes `... log prefix "screened-to-trusted " drop`), and
# explain to somebody holding a compliance checklist. The implicit deny is a
# safety net, never a statement of intent.
# ==========================================================================

# You can add all of the above live instead, without redeploying:
#   docker exec -it clab-netplus-acls-and-segmentation-fw nft add table ip filter
#
# Live rules do not survive `containerlab destroy`. To keep them, paste them
# into the TODO sections above and redeploy, or write the whole ruleset as one
# `nft -f -` block the way solution/fw/boot.sh does.

# PID 1 has to stay in the foreground or the container exits. `nft` applies
# rules and returns, so it cannot be the foreground process here.
exec tail -f /dev/null
