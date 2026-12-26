#!/bin/sh
# Reference solution for linux-routing-capstone. Run on gw:
#   docker exec -i clab-linux-routing-capstone-gw sh < solution/gw/solution.sh

# Forward between the LANs and the uplinks. rp_filter stays strict (all=1).
sysctl -w net.ipv4.ip_forward=1

# gw's own traffic, and anything without a more specific policy, uses isp-a.
ip route add default via 100.64.1.1

# One table per uplink, each with the LAN routes so internal traffic stays
# internal (the Module 3 trap).
mkdir -p /etc/iproute2/rt_tables.d
printf '100 isp_a\n200 isp_b\n' > /etc/iproute2/rt_tables.d/lab.conf
for t in isp_a isp_b; do
  ip route add 192.168.1.0/24 dev eth1 table $t
  ip route add 192.168.2.0/24 dev eth2 table $t
done
ip route add default via 100.64.1.1 table isp_a
ip route add default via 100.64.2.1 table isp_b

# Each LAN's source selects its uplink.
ip rule add from 192.168.1.0/24 lookup isp_a
ip rule add from 192.168.2.0/24 lookup isp_b
