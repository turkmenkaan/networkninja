#!/bin/sh
# fw - the filtering gateway (SOLUTION).
#
# The completed configuration for this node. The other three nodes boot fully
# configured already, so their files under configs/ are the answer as shipped
# and there is nothing to override.
#
#   eth1  192.168.10.1/24   TRUSTED LAN,       faces h1  (192.168.10.11)
#   eth2  192.168.20.1/24   SCREENED SUBNET,   faces web (192.168.20.20)
#   eth3  203.0.113.1/24    UNTRUSTED OUTSIDE, faces net (203.0.113.10)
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

# A Linux box only moves packets between interfaces when told to.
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

# Containerlab's management default route has to go, or traffic can cross
# between zones without passing this box at all. This runs after apk, which
# needs that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# --- SOLUTION: the ruleset ------------------------------------------------
# Applied as one file so the whole policy is visible at once, which is how you
# would keep it in production (/etc/nftables.conf). Typing the equivalent
# `nft add rule ...` commands one at a time gives an identical result, as long
# as the ct rule ends up above the segmentation drop.
#
# ORDER IS THE POLICY. nftables evaluates a chain top to bottom and the first
# terminal match (accept or drop) wins, so moving any line here changes what
# the firewall does. The two orderings that matter:
#   * ct state first, because it is the most frequently matched rule in any
#     real firewall and because everything below it then only ever sees NEW
#     connections.
#   * the segmentation drop last, BELOW ct state. Above it, that drop eats the
#     web server's replies to the trusted LAN and the permitted page stops
#     loading. This is the exact fault netplus-broken-firewall-policy is built
#     around.
#
# TO-CONFIRM: nftables inside a container needs the host kernel's nf_tables
# support plus CAP_NET_ADMIN in this namespace, AND a filter/forward hook,
# which is new ground for this repo and is a separate risk from the nat hook
# used in netplus-configure-nat-and-pat. See items 1 and 2 of the TO-CONFIRM
# block in topology.clab.yml. If this fails, nothing else in the lab can work.
nft -f - <<'EOF'
table ip filter {
  # FORWARD: traffic passing THROUGH this box between two interfaces. Traffic
  # addressed to fw itself goes to the input hook, which this lab leaves
  # unfiltered; a real firewall protects itself with an input chain too.
  chain forward {
    # The implicit deny, made explicit. Anything reaching the bottom of this
    # chain without matching is dropped, in silence, which is why every probe
    # in this lab carries a timeout.
    type filter hook forward priority filter ; policy drop ;

    # 1. Return traffic for anything already permitted. One rule, every
    #    direction, forever. It permits a packet because it belongs to a
    #    conversation this firewall already decided to allow, and it never
    #    lets anybody START one.
    ct state established,related accept

    # 2. Trusted LAN to the screened subnet's web server, TCP 80 only.
    iifname "eth1" oifname "eth2" ip daddr 192.168.20.20 tcp dport 80 accept

    # 3. Trusted LAN to the outside, anything.
    iifname "eth1" oifname "eth3" accept

    # 4. Outside to the screened subnet's web server, TCP 80 only, and
    #    nothing else. The `ip daddr` keeps it to one host and the
    #    `tcp dport` keeps it to one port.
    iifname "eth3" oifname "eth2" ip daddr 192.168.20.20 tcp dport 80 accept

    # 5. The screened subnet may not initiate into the trusted LAN. The chain
    #    policy already denies this; the rule exists so the intent is written
    #    down, auditable, and ready to log. In production this becomes:
    #      iifname "eth2" oifname "eth1" log prefix "screened-to-trusted " drop
    iifname "eth2" oifname "eth1" drop
  }
}
EOF

# If `priority filter` is rejected by this nftables build, substitute the
# numeric priority: `priority 0`.

# PID 1 has to stay in the foreground or the container exits. `nft` applies
# rules and returns, so it cannot be the foreground process here.
exec tail -f /dev/null
