#!/bin/sh
# Reference solution for linux-source-based-routing. Run on gw:
#   docker exec -i clab-linux-source-based-routing-gw sh < solution/gw/solution.sh

# 1. Name a new routing table. iproute2 reads extra names from rt_tables.d.
mkdir -p /etc/iproute2/rt_tables.d
echo "200 isp_b" > /etc/iproute2/rt_tables.d/lab.conf

# 2. The guest table: leave via isp-b.
ip route add default via 100.64.2.1 table isp_b

# 3. The rule: anything sourced from the guest LAN uses that table.
ip rule add from 192.168.2.0/24 lookup isp_b

# 4. The fix for the trap: the policy table must also know the local LANs,
#    or guest-to-staff traffic follows the default route out to isp-b.
ip route add 192.168.1.0/24 dev eth1 table isp_b
ip route add 192.168.2.0/24 dev eth2 table isp_b
