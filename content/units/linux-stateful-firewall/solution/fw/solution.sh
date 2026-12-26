#!/bin/sh
# Reference solution for linux-stateful-firewall. Run on fw:
#   docker exec -i clab-linux-stateful-firewall-fw sh < solution/fw/solution.sh

cat > /root/firewall.nft <<'NFT'
destroy table inet filter

table inet filter {
    chain input {
        type filter hook input priority filter; policy drop;

        ct state established,related accept
        ct state invalid drop
        iifname "lo" accept
        meta l4proto { icmp, ipv6-icmp } accept

        # Management page: inside only.
        iifname "eth2" tcp dport 9000 accept

        counter comment "input: dropped by policy"
    }

    chain forward {
        type filter hook forward priority filter; policy drop;

        ct state established,related accept
        ct state invalid drop

        # Inside hosts may start connections to the outside.
        iifname "eth2" oifname "eth1" accept

        # Outside may reach the public website, and ping for diagnostics.
        iifname "eth1" oifname "eth2" ip daddr 10.10.0.10 tcp dport 80 accept
        icmp type echo-request accept

        counter comment "forward: dropped by policy"
    }
}
NFT

nft -f /root/firewall.nft
