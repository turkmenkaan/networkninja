# Linux Networking path: kernel-feature spike

**Date:** 2026-12-25. **Purpose:** before writing any Linux Networking lab, find out which kernel features actually work inside containerlab nodes, because every lab node shares the learner's Docker host kernel.

**Environment:** containerlab 0.83.0 (run from `ghcr.io/srl-labs/clab`), Docker 27.4, Colima 0.8.1 VM, Ubuntu 24.04, kernel `6.8.0-50-generic`, aarch64. Two `alpine:3.22` linux nodes, `h1` (10.0.0.1) and `h2` (10.0.0.2), one link on eth1. Packages installed at boot: `iproute2 iproute2-tc nftables conntrack-tools wireguard-tools iperf3 tcpdump jq ethtool iputils`. The resulting versions were iproute2 6.15.0, nftables 1.1.3, conntrack-tools 1.4.8 and wireguard-tools 1.0.20250521.

**Platforms tested:**

| Platform | Kernel | Docker | containerlab |
|---|---|---|---|
| Colima 0.8.1 VM on macOS (Ubuntu 24.04), aarch64 | 6.8.0-50-generic | 27.4 | 0.83.0 (from the `ghcr.io/srl-labs/clab` image) |
| Native Linux (Ubuntu 24.04.3 server), x86_64 | 6.8.0-147-generic | 29.10.0 (snap) | 0.76.0 |

Docker Desktop for Mac and WSL2 are still untested. Both platforms ran the same two-node topology, package set and scripts (below). The tables show Colima results; the native Linux section lists only where it differs.

## Node privileges

containerlab `linux` nodes run with `privileged=true` by default (from `docker inspect`). That is what allows everything below.

## Can it be created inside a node?

| Feature | Result |
|---|---|
| `ip netns add`, `ip netns exec` | OK |
| veth pair, moving one end into a netns | OK |
| bridge, `vlan_filtering 1`, `stp_state 1` | OK |
| VLAN sub-interface (`eth1.10`) | OK |
| bond, mode 802.3ad (creation only) | OK |
| macvlan, dummy | OK |
| **VRF** (`type vrf table 10`) | **FAIL: `Unknown device type`.** `modinfo vrf` in the Colima VM says the module does not exist. |
| VXLAN, GRE, IPIP, Geneve, WireGuard | OK |
| `ip rule`, blackhole and unreachable routes | OK |
| `net.ipv4.ip_forward`, `rp_filter`, per-netns `ip_forward` | OK |
| **`net.netfilter.nf_conntrack_max`** | **FAIL: `Permission denied`** (not writable from a container's namespace) |
| nftables: inet filter table, ct state rule, ip nat masquerade, `nftrace`, `nft -j` | OK |
| `conntrack -L` | OK |
| tc: netem, htb, fq_codel, ingress matchall police, `tc -j` | OK |
| `ip -j`, `bridge -j` | OK |
| ethtool, nstat, `ss -tni` | OK |
| **skb drop-reason tracing** (`events/skb/kfree_skb`) | **FAIL:** no tracefs inside the node |
| IPv6 enabled on lab links | OK |

The vxlan, wireguard and sch_netem modules were loaded on demand in the VM when the nodes asked for them.

## Does traffic actually flow?

| Test | Result |
|---|---|
| namespace ↔ host over a veth | ping OK |
| VXLAN VNI 42 between h1 and h2 | ping OK over `vx0`. vx0 MTU 9450 on an eth1 MTU of 9500: the 50-byte VXLAN overhead, as expected. |
| WireGuard between h1 and h2 | ping OK, handshake recorded |
| GRE between h1 and h2 | ping OK |
| netem `delay 100ms` on h2 eth1 | ping rtt avg 100.2 ms |
| masquerade of a namespace subnet out eth1 | OK: tcpdump shows `192.168.50.2 > 10.0.0.2` on br0 leaving eth1 as `10.0.0.1 > 10.0.0.2`, reply de-NATed back |
| `nft monitor trace` | OK: shows the packet, the matching rule and the policy verdict |
| bridge FDB learning | OK: entries learned in `bridge -j fdb` |
| `ip rule from 192.168.50.0/24 lookup 100` | `ip route get ... from 192.168.50.2 iif br0` returns `table 100`, as expected |
| IPv6 ULA ping and neighbour discovery | ping OK, neighbour `REACHABLE` |

## Native Linux (x86_64) results

The same creation script and functional tests ran on 2026-12-26. Everything that passed on Colima passed here too, with these differences:

- **VRF works.** `modinfo vrf` finds the module, `ip link add vrf-blue type vrf table 10` succeeds, and a dummy interface enslaved to the VRF gives `ip route get 172.16.1.5 vrf vrf-blue` → `dev dum0 table 10`.
- **The management route did not mask anything.** A ping to a nonexistent address got no answer, unlike on Colima. The eth0 default route via the containerlab management network (`172.20.20.1`) is still present, so traffic to non-lab destinations still leaves through eth0. The convention to remove it stands.
- **Same failures as Colima:** `nf_conntrack_max` is `Permission denied` and drop-reason tracing is unavailable, so these are container limits, not Colima quirks.
- **LACP negotiates.** Inside h1, two veth pairs joined an 802.3ad bond in the node to one in a namespace (`lacp_rate fast`). Both members joined aggregator 1, the partner MAC was learned, ping worked, and ping still worked after one member went down. `ip -j -d link show bondA` exposes `linkinfo.info_data.ad_info` (aggregator, num_ports, partner_mac), so LACP state can be graded. This was not tested on Colima.
- Measured details matched Colima: vx0 MTU 9450 on eth1 MTU 9500, netem 100 ms → avg rtt 100.08 ms, masquerade visible in `conntrack -L` (reply addressed to `10.0.0.1`), and 3 `nft monitor trace` lines per traced packet.

## Findings that change the outline

1. **VRF works on native Linux but not on Colima** (no `vrf` module in that kernel). A VRF lab would therefore have to be "Linux host only", or VRF stays conceptual in 3.3. Docker Desktop and WSL2 are unknown.
2. **A "conntrack table full" fault cannot be planted,** because `nf_conntrack_max` is read-only inside a node. It was dropped from the troubleshooting gauntlet and is taught conceptually in 4.2.
3. **Drop-reason tracing is not available in nodes.** 6.3 is conceptual.
4. **The management default route can mask mistakes (seen on Colima only).** Before vx0 existed, `ping 10.9.9.2` from h1 still got replies: the request left through eth0, the containerlab management network, and conntrack recorded `src=172.31.99.2 dst=10.9.9.2`. Labs must delete the eth0 default route after `apk add`, and checks must ping with `-I <interface>`.
5. **containerlab links default to MTU 9500.** MTU and tunnel labs must set 1500 explicitly.
6. **A policy-routing trap was hit, but the spike's explanation of it was wrong.** With `ip rule from 192.168.50.0/24 lookup 100` and table 100 holding only a default route, pings from the namespace failed. The spike guessed that rp_filter's reverse lookup went through table 100 and failed there. That was not isolated, and Module 3 testing showed `from`-based rules pass strict rp_filter. The verified mechanism (lab `linux-source-based-routing`, both platforms): a policy table with only a default route sends *all* traffic from that source, including traffic to other local networks, to the uplink. It comes back from the ISP and is then dropped by strict rp_filter, or loops until TTL expiry if filtering is off. See `linux-networking-labs.md`, Module 3.

## Not tested

- An LACP bond negotiating *between two nodes* over two containerlab links. It was tested between a node and a namespace inside it, on native Linux only.
- Docker Desktop for Mac and WSL2.
- XDP program attach (out of scope; conceptual).

## To re-run on another platform

Deploy two `alpine:3.22` linux nodes with one eth1 link and the package list above, then pipe this script into h1 (`docker exec -i clab-linux-spike-h1 sh < spike-create.sh`). The functional tests are the commands in the second table. Re-run on Docker Desktop for Mac, WSL2 and native Linux, and add a column per platform to the first table. (The script lacked `iptables`, so its `iptables-legacy` line failing is expected and was ignored.)

```sh
t(){ name=$1; shift; if out=$("$@" 2>&1); then echo "OK   $name"; else echo "FAIL $name :: $out" | head -c 220; echo; fi; }
t netns-add        ip netns add ns1
t netns-exec       ip netns exec ns1 ip -j link show lo
t veth             ip link add v0 type veth peer name v1
t veth-into-ns     ip link set v1 netns ns1
t bridge           ip link add br0 type bridge
t bridge-vlanfilt  ip link set br0 type bridge vlan_filtering 1
t bridge-stp       ip link set br0 type bridge stp_state 1
t vlan-subif       ip link add link eth1 name eth1.10 type vlan id 10
t bond-lacp        ip link add bond0 type bond mode 802.3ad
t macvlan          ip link add mv0 link eth1 type macvlan mode bridge
t dummy            ip link add dum0 type dummy
t vrf              ip link add vrf-blue type vrf table 10
t vxlan            ip link add vx0 type vxlan id 42 remote 10.0.0.2 dstport 4789 dev eth1
t wireguard        ip link add wg0 type wireguard
t gre              ip link add gre1 type gre remote 10.0.0.2 local 10.0.0.1
t ipip             ip link add ipip1 type ipip remote 10.0.0.2 local 10.0.0.1
t geneve           ip link add gnv0 type geneve id 7 remote 10.0.0.2
t ip-rule          ip rule add from 192.0.2.0/24 table 100
t route-blackhole  ip route add blackhole 198.51.100.0/24
t route-unreach    ip route add unreachable 203.0.113.0/24
t sysctl-fwd       sysctl -w net.ipv4.ip_forward=1
t sysctl-rpf       sysctl -w net.ipv4.conf.all.rp_filter=1
t sysctl-ns-fwd    ip netns exec ns1 sysctl -w net.ipv4.ip_forward=1
t sysctl-ct-max    sysctl -w net.netfilter.nf_conntrack_max=100000
t nft-table        nft add table inet t
t nft-chain        nft add chain inet t in '{ type filter hook input priority 0; policy accept; }'
t nft-ct-rule      nft add rule inet t in ct state established,related counter accept
t nft-nat          sh -c "nft add table ip nat && nft add chain ip nat post '{ type nat hook postrouting priority 100; }' && nft add rule ip nat post oifname eth1 masquerade"
t nft-trace-rule   nft add rule inet t in meta nftrace set 1
t nft-json         sh -c 'nft -j list ruleset | jq -e .nftables >/dev/null'
t conntrack-list   conntrack -L
t tc-netem         tc qdisc add dev dum0 root netem delay 50ms loss 1%
t tc-htb           sh -c 'tc qdisc add dev eth1.10 root handle 1: htb default 10 && tc class add dev eth1.10 parent 1: classid 1:10 htb rate 10mbit'
t tc-fq_codel      tc qdisc add dev mv0 root fq_codel
t tc-ingress-police sh -c 'tc qdisc add dev v0 ingress && tc filter add dev v0 parent ffff: matchall action police rate 1mbit burst 10k drop'
t tc-json          sh -c 'tc -j qdisc show | jq -e "length>0" >/dev/null'
t ip-json          sh -c 'ip -j route show | jq -e . >/dev/null && bridge -j fdb show | jq -e . >/dev/null'
t iptables-legacy  sh -c 'command -v iptables'
t ethtool          ethtool -i eth1
t nstat            nstat -a
t ss-info          ss -tni
t drop-reasons     sh -c 'ls /sys/kernel/tracing/events/skb/kfree_skb 2>/dev/null || ls /sys/kernel/debug/tracing/events/skb/kfree_skb'
t ipv6-on          sh -c 'sysctl -n net.ipv6.conf.eth1.disable_ipv6 | grep -qx 0'
```
