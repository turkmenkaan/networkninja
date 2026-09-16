#!/bin/sh
# r2 - SITE B router, hub, and internet edge (SOLUTION).
#
# This node carries the whole design. It is the only router with more than one
# direction to choose between, so it is the only one that cannot solve its
# routing with a single default route, and it is the only router facing the
# outside, so it is the only one that translates.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils nftables conntrack-tools curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3 4; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 192.168.20.1/24 dev eth1
ip addr add 10.0.12.2/24 dev eth2
ip addr add 10.0.23.2/24 dev eth3
ip addr add 203.0.113.1/24 dev eth4

ip route del default 2>/dev/null || true

# ---------------------------------------------------------------- routing
# Four connected routes come free: 192.168.20.0/24, 10.0.12.0/24,
# 10.0.23.0/24 and 203.0.113.0/24. The two remote site LANs do not, and they
# point in different directions, which is why a default route cannot do this
# job here even though it does it on both spokes.
ip route add 192.168.10.0/24 via 10.0.12.1    # Site A, behind r1
ip route add 192.168.30.0/24 via 10.0.23.3    # Site C, behind r3

# No default route is needed: net is directly connected, and there is nothing
# beyond it. Adding `ip route add default via 203.0.113.10` is harmless and
# also pointless, because net has no route into private space and would drop
# whatever it received.

# ------------------------------------------------------------ translation
# TO-CONFIRM: every nft command below is schema-correct and completely
# unproven inside a container. nftables needs NET_ADMIN and the host kernel's
# nf_tables, nf_nat and nf_conntrack modules. If `nft` reports "Operation not
# supported", that is an environment problem, not a config problem.
if ! nft list ruleset >/dev/null 2>&1; then
  echo "WARN: nft is not usable in this container; NAT will not be configured."
fi

nft add table ip nat

# Source NAT, on the way out, ON THE EDGE INTERFACE ONLY. The oifname match
# is the whole design: inter-site traffic leaves through eth2 or eth3 and is
# never touched, so Site A still sees Site C's real address while net sees
# only 203.0.113.1. Widen this rule and the sites start translating each
# other, which breaks the reachability matrix in a way that looks like a
# routing fault and is not.
nft 'add chain ip nat postrouting { type nat hook postrouting priority srcnat ; policy accept ; }'
nft add rule ip nat postrouting ip saddr 192.168.0.0/16 oifname eth4 masquerade

# Destination NAT, on the way in. One port, one destination. Everything else
# arriving on eth4 has no inbound path at all, because nothing creates one.
# The reply half is NOT here: it is the default route on r1, which is what
# sends h1's answer back toward this router instead of nowhere.
nft 'add chain ip nat prerouting { type nat hook prerouting priority dstnat ; policy accept ; }'
nft add rule ip nat prerouting iifname eth4 tcp dport 8080 dnat to 192.168.10.11:80

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
