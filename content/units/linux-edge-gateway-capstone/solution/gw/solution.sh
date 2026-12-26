#!/bin/sh
# Reference solution for linux-edge-gateway-capstone. Run on gw:
#   docker exec -i clab-linux-edge-gateway-capstone-gw sh < solution/gw/solution.sh

cat > /root/edge.nft <<'NFT'
destroy table inet filter
destroy table ip edge_nat

define LAN = "eth1"
define DMZ = "eth2"
define WAN = "eth3"

table inet filter {
    chain input {
        type filter hook input priority filter; policy drop;
        ct state established,related accept
        ct state invalid drop
        iifname "lo" accept
        meta l4proto { icmp, ipv6-icmp } accept
        iifname $LAN tcp dport 9000 accept
    }

    chain forward {
        type filter hook forward priority filter; policy drop;
        ct state established,related accept
        ct state invalid drop

        # LAN may go anywhere: the internet and the DMZ (admin page included).
        iifname $LAN accept

        # The DMZ server may reach the internet, but never start into the LAN.
        iifname $DMZ oifname $WAN accept

        # The one published service. DNAT has already rewritten the
        # destination by the time forward runs, so match the inside address.
        iifname $WAN ip daddr 172.16.0.20 tcp dport 80 ct status dnat accept
    }
}

table ip edge_nat {
    chain prerouting {
        type nat hook prerouting priority dstnat;
        iifname $WAN tcp dport 80 dnat to 172.16.0.20:80
    }

    chain postrouting {
        type nat hook postrouting priority srcnat;
        oifname $WAN masquerade
    }
}
NFT

nft -f /root/edge.nft
