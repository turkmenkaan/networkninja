#!/bin/sh
# fw - the filtering router between all five segments.
#
#   eth1  192.168.10.1/24   WEB TIER    web   192.168.10.11, httpd on 80
#   eth2  192.168.20.1/24   APP TIER    app   192.168.20.11, httpd on 8080
#   eth3  192.168.30.1/24   DATA TIER   db    192.168.30.11, listener on 5432
#   eth4  192.168.40.1/24   DATA TIER   files 192.168.40.11, httpd on 80
#   eth5  192.168.50.1/24   GUEST       guest 192.168.50.11
#
# Every segment is directly connected, so fw needs no routes of its own. What
# it has is a policy, and the policy is the entire subject of this lab.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only. nftables is the filter engine; busybox `ip`
# has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq curl nftables \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only moves packets between interfaces when told to. Without this,
# fw is five separate hosts wearing a trenchcoat and no ruleset can save it.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# Reset all five interfaces to a known state, then address them. One gateway
# address per segment.
i=1
for a in 192.168.10.1 192.168.20.1 192.168.30.1 192.168.40.1 192.168.50.1; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip addr add $a/24 dev eth$i
  ip link set eth$i up
  i=$((i + 1))
done

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, traffic that this lab expects to be
# filtered can leave through eth0 instead and be answered without passing a
# single rule. This runs after apk, which needs that path to reach the Alpine
# CDN.
ip route del default 2>/dev/null || true

# --- The policy -----------------------------------------------------------
# Applied as one file so the whole ruleset is visible at once, which is how you
# would keep it in production (/etc/nftables.conf). Typing the equivalent
# `nft add rule ...` commands one at a time gives an identical result, and a
# rule added that way lands at the BOTTOM of the chain unless you use
# `nft insert`.
#
# TO-CONFIRM: a `filter` table with a dropping forward chain is new ground in
# this repo. It needs the host kernel's nf_tables plus CAP_NET_ADMIN in this
# namespace, and the `ct state` match needs nf_conntrack. If `priority filter`
# is rejected by this nftables build, the numeric equivalent is `priority 0`.
# See items 1 and 2 of the TO-CONFIRM block in topology.clab.yml.
nft -f - <<'EOF'
table ip filter {
  chain forward {
    type filter hook forward priority filter ; policy drop ;

    # Return traffic for anything already allowed. With a dropping policy this
    # is the only reason a reply ever gets home.
    ct state established,related accept

    # App tier containment, added during the March incident review.
    ip saddr 192.168.20.0/24 drop

    # Web tier to the application server.
    ip saddr 192.168.10.0/24 ip daddr 192.168.20.0/24 tcp dport 8000 accept

    # Application server to the database.
    ip saddr 192.168.20.0/24 ip daddr 192.168.30.0/24 tcp dport 5432 accept

    # Application server to the document store.
    ip saddr 192.168.20.0/24 ip daddr 192.168.40.0/24 tcp dport 80 accept

    # Site-wide HTTP: the public site on the web tier is meant to be reachable
    # from every segment, guest wifi included.
    tcp dport 80 accept

    # Anything not accepted above falls through to the chain policy, which is
    # drop. That is the implicit deny.
  }
}
EOF

# PID 1 has to stay in the foreground or the container exits. `nft` applies
# rules and returns, so it cannot be the foreground process here.
exec tail -f /dev/null
