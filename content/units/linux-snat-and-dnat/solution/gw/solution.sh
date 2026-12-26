#!/bin/sh
# Reference solution for linux-snat-and-dnat. Run on gw:
#   docker exec -i clab-linux-snat-and-dnat-gw sh < solution/gw/solution.sh

nft add table ip edge_nat

# SNAT: everything leaving the WAN takes gw's public address.
nft add chain ip edge_nat postrouting '{ type nat hook postrouting priority srcnat; }'
nft add rule ip edge_nat postrouting oifname "eth3" masquerade

# DNAT: port 8080 on the public address is forwarded to srv's web server.
nft add chain ip edge_nat prerouting '{ type nat hook prerouting priority dstnat; }'
nft add rule ip edge_nat prerouting iifname "eth3" tcp dport 8080 dnat to 192.168.2.20:80
