#!/bin/sh
# fw - the filtering router between all five segments (SOLUTION).
#
# The corrected policy. The other five nodes boot fully configured already, so
# their files under configs/ are the answer as shipped and there is nothing to
# override. Every fault in this lab lives in the ruleset at the bottom of this
# file.
#
#   eth1  192.168.10.1/24   WEB TIER    web   192.168.10.11, httpd on 80
#   eth2  192.168.20.1/24   APP TIER    app   192.168.20.11, httpd on 8080
#   eth3  192.168.30.1/24   DATA TIER   db    192.168.30.11, listener on 5432
#   eth4  192.168.40.1/24   DATA TIER   files 192.168.40.11, httpd on 80
#   eth5  192.168.50.1/24   GUEST       guest 192.168.50.11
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

# A Linux box only moves packets between interfaces when told to.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# Reset all five interfaces to a known state, then address them.
i=1
for a in 192.168.10.1 192.168.20.1 192.168.30.1 192.168.40.1 192.168.50.1; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip addr add $a/24 dev eth$i
  ip link set eth$i up
  i=$((i + 1))
done

# Containerlab's management default route has to go, or filtered traffic can
# leave through eth0 and be answered without passing a single rule. This runs
# after apk, which needs that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# --- SOLUTION: the corrected policy ---------------------------------------
# Three changes from configs/fw/boot.sh:
#
#   1. The blanket `ip saddr 192.168.20.0/24 drop` is GONE. It sat above the
#      two rules that describe what the app tier is allowed to do, so those
#      rules could never match. The chain policy is already drop, so the app
#      tier is still denied everything this file does not name: the rule was
#      not adding security, it was deleting two rules from a distance.
#   2. The web-to-app permit names 8080, the port `app` actually listens on.
#   3. An explicit segmentation deny for guest into the data tier, placed
#      ABOVE the site-wide HTTP accept, and the site-wide accept narrowed to
#      the web tier as its destination.
#
# Change 3 is belt and braces on purpose. Either half alone satisfies every
# objective in tasks.yaml. Keeping both means the segmentation survives the
# next person who widens the HTTP rule, which is the failure mode that put
# this ticket on your desk in the first place.
#
# ORDER IS THE WHOLE POINT OF THIS FILE. nftables evaluates a chain top to
# bottom and the first terminal verdict wins, so specific rules go above
# general ones and every deny goes above the accept it is meant to carve out
# of. Read the comments as a policy document, then read the rules and check
# they say the same thing.
#
# TO-CONFIRM: a `filter` table with a dropping forward chain is new ground in
# this repo. If `priority filter` is rejected by this nftables build, the
# numeric equivalent is `priority 0`. If the anonymous set in rule 2 is
# rejected, split it into two rules, one per destination prefix. See items 1
# and 2 of the TO-CONFIRM block in topology.clab.yml.
nft -f - <<'EOF'
table ip filter {
  chain forward {
    type filter hook forward priority filter ; policy drop ;

    # 1. Return traffic for anything already allowed. With a dropping policy
    #    this is the only reason a reply ever gets home, so it goes first and
    #    it does not get deleted while you are tidying the rules below it.
    ct state established,related accept

    # 2. SEGMENTATION. The guest network never reaches the data tier. This is
    #    above the site-wide HTTP accept because the site-wide accept would
    #    otherwise match a guest connection to the file server on port 80.
    ip saddr 192.168.50.0/24 ip daddr { 192.168.30.0/24, 192.168.40.0/24 } drop

    # 3. Web tier to the application server, on the port it listens on.
    ip saddr 192.168.10.0/24 ip daddr 192.168.20.0/24 tcp dport 8080 accept

    # 4. Application server to the database. Nothing else reaches the database,
    #    including the web tier, which is what the three-tier split is for.
    ip saddr 192.168.20.0/24 ip daddr 192.168.30.0/24 tcp dport 5432 accept

    # 5. Application server to the document store.
    ip saddr 192.168.20.0/24 ip daddr 192.168.40.0/24 tcp dport 80 accept

    # 6. Site-wide HTTP to the public site, guest wifi included. Narrowed to
    #    the web tier as the destination: "port 80" was never the policy, "the
    #    public site" was.
    ip daddr 192.168.10.0/24 tcp dport 80 accept

    # Anything not accepted above falls through to the chain policy, which is
    # drop. That is the implicit deny, and it is doing most of the work here.
  }
}
EOF

# PID 1 has to stay in the foreground or the container exits. `nft` applies
# rules and returns, so it cannot be the foreground process here.
exec tail -f /dev/null
