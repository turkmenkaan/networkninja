#!/bin/sh
# gw - the NAT gateway (SOLUTION).
#
# The completed configuration for this node. The other three nodes boot fully
# configured already, so their files under configs/ are the answer as shipped
# and there is nothing to override.
#
#   eth1  192.168.10.1/24   INSIDE, faces h1  (192.168.10.11)
#   eth2  192.168.20.1/24   INSIDE, faces www (192.168.20.20)
#   eth3  203.0.113.1/24    OUTSIDE, faces net (203.0.113.10)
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

# A Linux box only moves packets between interfaces when told to.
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

# Containerlab's management default route has to go, or inside traffic can be
# answered without gw translating anything. This runs after apk, which needs
# that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# --- SOLUTION: the ruleset ------------------------------------------------
# Applied as one file so the whole ruleset is visible at once, which is how you
# would keep it in production (/etc/nftables.conf). Typing the equivalent
# `nft add ...` commands one at a time gives an identical result.
#
# TO-CONFIRM: nftables inside a container needs the host kernel's nf_tables and
# NAT support plus CAP_NET_ADMIN in this namespace. If this fails, nothing else
# in the lab can work. See item 1 of the TO-CONFIRM block in topology.clab.yml.
nft -f - <<'EOF'
table ip nat {
  # PREROUTING: first moment after a packet arrives, and the only place where
  # rewriting the DESTINATION still steers the routing decision.
  chain prerouting {
    type nat hook prerouting priority dstnat ; policy accept ;

    # The port forward. TCP arriving on the outside interface for 8080 is
    # really for www on 80. Outside port and inside port differ on purpose.
    iifname "eth3" tcp dport 8080 dnat to 192.168.20.20:80
  }

  # POSTROUTING: last moment before a packet leaves, which is where rewriting
  # the SOURCE cannot disturb any routing decision that has already been made.
  chain postrouting {
    type nat hook postrouting priority srcnat ; policy accept ;

    # PAT for everything leaving through the outside interface. Matching on the
    # outgoing interface rather than on a source prefix covers both inside
    # subnets and leaves inside-to-inside traffic untranslated, which is right:
    # that traffic is routed, not translated.
    oifname "eth3" masquerade
  }
}
EOF

# If `priority srcnat` / `priority dstnat` are rejected by this nftables build,
# substitute the numeric priorities: 100 for postrouting, -100 for prerouting.

# PID 1 has to stay in the foreground or the container exits. `nft` applies
# rules and returns, so it cannot be the foreground process here.
exec tail -f /dev/null
