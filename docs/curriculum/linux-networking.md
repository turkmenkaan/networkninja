# Path: Linux Networking Stack

> Goal: take a learner who can already configure a network from "I type `ip addr` and it works" to understanding what the Linux kernel actually does with a packet: namespaces and virtual links, the kernel's routing tables and policy routing, netfilter, conntrack and NAT, overlays and tunnels, and queueing. By the end they can build container networking by hand and debug a misbehaving Linux router from first principles.

- **Level:** intermediate.
- **Prerequisites for the path:** IP addressing and subnetting, and a Linux shell. **Network+ Hands-On Labs** is the recommended background. This path does not re-teach what Network+ covers (bridges as switches, VLAN trunks, an nftables gateway, the basic `ip` / `ss` / `tcpdump` toolbox); it cross-links those units and goes one level down, into how the kernel implements them.
- **Angle:** every unit answers "what is the kernel doing?", not just "what do I type?". The running theme is that your laptop's kernel is already a router, a switch and a firewall, and that containers and clouds are built from the same parts.
- **Network OS:** Linux (the learner's own Docker host kernel). Nodes are `alpine:3.22` with full `iproute2` and friends installed at boot (see the lab conventions below). No FRR.
- **Module rhythm:** theory → guided practice → blank-slate `challenge` capstone. Module 1 is conceptual and closes with an observation lab.
- **IPv6:** IPv4 throughout, with IPv6 taught inside the units where it changes the picture: link-local addresses and neighbour discovery (1.5, 2.2), `ip -6 route` (3.1), and the `inet` family in nftables (4.3).
- **Out of scope:** hands-on eBPF/XDP programming (taught conceptually in 6.3), hands-on VRFs (taught conceptually in 3.3; the module is missing on some platforms), distro persistence layers (netplan, NetworkManager, systemd-networkd, `/etc/network/interfaces`; this path is about runtime kernel state), legacy iptables as a primary tool (mentioned, nftables is taught), Open vSwitch, SR-IOV and DPDK, and kernel internals below the level of hooks and queues.

Legend: `L` = lesson · `G` = guided lab · `C` = challenge lab

---

## Module 1: How Linux Moves a Packet

*Before configuring anything: why Linux is a network OS, the path a packet takes through the kernel, and the object model behind `ip`. Conceptual, closing with a pure-observation lab.*

**Learning objectives:** explain where Linux runs as a network OS (hosts, container platforms, cloud gateways, whitebox switches); trace a packet from the NIC through XDP, tc, netfilter and the routing decision to a socket or back out; describe links, addresses, routes and neighbours as kernel objects managed over netlink; read a host's network state with `ip -j`, `ss`, `nstat` and `/proc/sys/net`.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 1.1 | `linux-kernel-as-network-os` | L | | Why Linux is everywhere in networking: servers, Docker and Kubernetes, cloud NAT gateways and load balancers, whitebox switches (SONiC, Cumulus). The kernel as the data plane; userspace as the control plane. |
| 1.2 | `linux-packet-path` | L | | The receive and transmit paths: NIC and driver, XDP, tc ingress/egress, netfilter hooks, the routing decision (local delivery vs forward), sockets. Where each later module plugs in. |
| 1.3 | `linux-iproute2-model` | L | | Links, addresses, routes, neighbours and rules as kernel objects; netlink; `ip` vs the legacy `ifconfig` / `route` / `arp` / `brctl`; `ip -j` JSON output; why BusyBox `ip` is not enough. |
| 1.4 | `lab-environment-setup` | L | | (Reused.) Install Docker and Containerlab. Prerequisite for every lab below. |
| 1.5 | `linux-observe-a-host` | G | guided | A two-host lab boots ready. Pure observation: `ip -j link/addr/route/neigh`, IPv6 link-local addresses and neighbour entries, `ss -tuna`, `nstat`, and a few `/proc/sys/net` knobs. Includes the containerlab management interface (eth0) and why labs ignore it. No configuration. |

---

## Module 2: Namespaces and Virtual Links

*Build container networking by hand. A container's network is mostly a namespace plus a veth pair plus a bridge, and after this module the learner can build Docker's default network from nothing.*

**Learning objectives:** explain what a network namespace isolates; create namespaces and connect them with veth pairs; build a Linux bridge and read its forwarding database; reproduce the topology of Docker's `docker0` network with plain `ip` commands.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 2.1 | `linux-network-namespaces` | L | | What a netns isolates (links, addresses, routes, firewall, sysctls, sockets); how containers use them; `ip netns`, `nsenter`; the fact that every containerlab node is itself a namespace. |
| 2.2 | `linux-veth-pairs` | G | guided | Inside one host node: two namespaces, one veth pair, addresses on each end, first ping. Then IPv6 link-local and neighbour discovery across the same pair. |
| 2.3 | `linux-bridge-by-hand` | G | guided | A bridge with three namespaces attached by veths: MAC learning, `bridge -j fdb`, ageing, and the bridge's own IP as a gateway. Cross-links `netplus-build-vlans-and-a-trunk` for VLAN filtering. |
| 2.4 | `linux-build-docker0` | C | challenge | **Blank slate:** rebuild Docker's default network on a host node: a bridge, three "containers" (namespaces), a gateway address, forwarding, and reachability to a second host node. No NAT yet (that is Module 4). |

---

## Module 3: Routing in the Kernel

*The kernel's routing tables are richer than "a list of routes". Multiple tables, rules, route types and reverse-path filtering, plus the classic traps they create.*

**Learning objectives:** explain the FIB, longest-prefix match, route types and scope, and use `ip route get` to ask the kernel what it would do; turn a Linux host into a router; explain reverse-path filtering and diagnose an rp_filter drop; route by source with `ip rule` and multiple tables; describe what VRFs add.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 3.1 | `linux-routing-tables` | L | | The FIB and longest-prefix match; the `local` and `main` tables; route types (unicast, local, blackhole, unreachable, prohibit); scope and preferred `src`; metrics; `ip route get`; `ip -6 route`. |
| 3.2 | `linux-host-as-router` | G | guided | Three nodes, two subnets: enable `net.ipv4.ip_forward`, add static routes, prove the path with `ip route get` and `traceroute`. Then break it with asymmetric routing and watch `rp_filter` drop the replies. |
| 3.3 | `linux-policy-routing` | L | | Routing policy database: `ip rule` priorities, multiple tables, selectors (`from`, `iif`, `fwmark`); why a policy table needs its own connected routes; VRFs as the bigger version of the same idea. **Concept only, by decision:** no VRF lab, because the `vrf` module is missing on some learner platforms (Colima). Examples may show `ip vrf` commands and output, but the lesson must not ask the learner to run them. |
| 3.4 | `linux-source-based-routing` | G | guided | A gateway with two uplinks: route the guest LAN out the second uplink with `ip rule` and a named table. Verified trap: a policy table holding only a default route sends guest-to-staff traffic out to the ISP; strict `rp_filter` drops it when it comes back (without filtering it loops until TTL expiry). Fix: LAN routes in the table, or a `to <internal> lookup main` rule. |
| 3.5 | `linux-routing-capstone` | C | challenge | **Blank slate:** a small site with two uplinks and two internal subnets; route each subnet out its designated uplink, keep internal traffic internal, and prove every path with `ip route get` and pings. |

---

## Module 4: Netfilter, Conntrack and NAT

*Where firewalls and NAT really live. Hooks, priorities and connection tracking, and how to see which rule a packet actually hit.*

**Learning objectives:** name the five netfilter hooks and where they sit on the packet path; explain tables, chains, priorities and verdicts in nftables (and how iptables-nft maps onto them); explain connection tracking states and why NAT depends on conntrack; build a stateful firewall and SNAT/DNAT; trace a packet through the ruleset with `nftrace`.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 4.1 | `linux-netfilter-hooks` | L | | prerouting, input, forward, output, postrouting; base chains, priorities and verdicts; families (`ip`, `ip6`, `inet`, `bridge`); nftables vs iptables-legacy vs iptables-nft. |
| 4.2 | `linux-conntrack` | L | | The connection tracking table; states (new, established, related, invalid); per-protocol timeouts; why NAT is per-connection; `conntrack -L`; table limits (conceptual: `nf_conntrack_max` cannot be changed from inside a lab node). |
| 4.3 | `linux-stateful-firewall` | G | guided | An `inet` table protecting a host and a forwarded subnet: ct state rules, counters, the default-drop policy, and `nft monitor trace` to see exactly which rule matched. Cross-links `netplus-acls-and-segmentation`. |
| 4.4 | `linux-snat-and-dnat` | G | guided | A home-router-style gateway: masquerade two private LANs out the WAN (the "internet" node has no route to private space), then port-forward 203.0.113.2:8080 to an inside server; watch both translations in `conntrack -L` and in `tcpdump` on each side. |
| 4.5 | `linux-edge-gateway-capstone` | C | challenge | **Blank slate:** an edge gateway between a LAN, a DMZ server and an "internet" node: default-drop stateful filtering, masquerade, the DMZ website published via DNAT, a DMZ that cannot start connections into the LAN, and a LAN-only management page. |

---

## Module 5: Overlays and Tunnels

*Encapsulation, and what it costs. How Kubernetes overlays and site-to-site VPNs are built from kernel link types.*

**Learning objectives:** explain encapsulation overhead and diagnose MTU black holes; configure 802.1Q sub-interfaces and a bond; build a VXLAN overlay joining namespaces on two hosts; build a WireGuard tunnel and explain its cryptokey routing.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 5.1 | `linux-tunnels-and-mtu` | L | | GRE, IPIP, VXLAN, Geneve, WireGuard: what each wraps and adds; overhead per encapsulation; MTU, PMTUD, ICMP "fragmentation needed", and black holes. |
| 5.2 | `linux-vlans-and-bonding` | G | guided | VLAN sub-interfaces (`eth1.10`) on a host, and a two-link LACP bond (802.3ad) between two nodes; read bond state and fail one member. |
| 5.3 | `linux-vxlan-overlay` | G | guided | Two host nodes, each with namespaces on a local bridge, joined by VXLAN (VNI 42, UDP 4789): the same layer-2 segment across a layer-3 network, as flannel's VXLAN backend does. Watch the outer and inner headers in `tcpdump` and see the 50-byte MTU cost. |
| 5.4 | `linux-wireguard-tunnel` | G | guided | Keys, peers, `allowed-ips` as cryptokey routing, handshakes in `wg show`, and routing a subnet through the tunnel. |
| 5.5 | `linux-overlay-capstone` | C | challenge | **Blank slate:** connect two sites' namespace subnets over the "internet" node with an encrypted overlay, sized so a full-size packet crosses without fragmentation. |

---

## Module 6: Queues, Performance and Troubleshooting

*What happens when the link is busy, and how to find out why a packet vanished.*

**Learning objectives:** explain transmit queues, qdiscs and the default `fq_codel`; shape and police traffic and emulate bad links with netem; find drops with `ip -s`, `nstat`, `ss -i` and conntrack; describe where eBPF and XDP fit; debug a broken Linux router by working the packet path.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 6.1 | `linux-qdiscs-and-tc` | L | | Transmit queues, qdiscs (pfifo_fast, fq_codel, fq), classful vs classless, shaping vs policing, bufferbloat, ingress policing. |
| 6.2 | `linux-netem-and-shaping` | G | guided | Add delay and loss with netem, shape a link with htb, police ingress; measure each with `ping` and `iperf3` and read `tc -s -j qdisc`. |
| 6.3 | `linux-observability-and-ebpf` | L | | Counters and where drops show up (`ip -s link`, `nstat`, `ss -i`, `conntrack -S`); skb drop reasons; what eBPF and XDP are and how tools like Cilium, pwru and bpftrace use them. Conceptual: tracing is not available inside lab nodes (see the spike findings). |
| 6.4 | `linux-troubleshooting-gauntlet` | C | challenge | **Path capstone:** a multi-node network with several independent faults planted across the stack, each one taught earlier: a missing forwarding sysctl, a policy table with no route back plus strict rp_filter, an MTU black hole on a tunnel, a firewall rule in the wrong chain, a NAT rule on the wrong interface. Find and fix each. |

---

## Linux lab conventions

These are the deltas from the FRR lab pattern in `.claude/skills/network-ninja-module-creator/SKILL.md`, informed by the SNMP path's conventions and by the kernel-feature spike recorded in `docs/verification/linux-networking-spike.md`. Nothing here is implemented yet.

- **Image:** `alpine:3.22` (a verified tag), with packages installed at boot by `apk add --no-cache`: `iproute2 iproute2-tc nftables conntrack-tools wireguard-tools iperf3 tcpdump jq ethtool iputils`. The full `iproute2` package is required: BusyBox `ip` has no `-j` JSON output and no tc. This keeps the SNMP path's boot-time CDN dependency; pre-baked images (shared with the Network+ `nn-host` / `nn-gateway` plan) are deferred, not rejected.
- **Nodes:** containerlab `linux` nodes are privileged by default, which is what lets learners create namespaces, links, nftables rules and qdiscs inside them. Each node is a "host"; Module 2 and later create namespaces inside host nodes.
- **The host kernel is the lab kernel.** Every container shares the learner's Docker host kernel (Docker Desktop's VM, Colima, WSL2 or native Linux). A lab may only depend on a feature confirmed on the supported platforms. Anything missing on one of them is taught conceptually or marked "Linux host only".
- **Management interface:** containerlab gives every node `eth0` with a default route to its management network. On Colima the spike showed this hiding mistakes: a ping to an address that existed nowhere in the lab still got a reply, out of eth0. Native Linux did not answer, but the route still leaks any non-lab traffic out of eth0. Each node's `cmd:` must finish `apk add` first and then delete the eth0 default route, so the lab's own routes are the only ones that matter; labs needing an "internet" use a lab node for it.
- **Boot sequence (implemented in `linux-observe-a-host`):** one `cmd:` per node runs `apk add -q --no-progress --no-cache <packages>`, then the `[ -f /lab/setup.sh ]` bind-mount guard, then deletes the eth0 default routes, then `sh /lab/setup.sh`, then `tail -f /dev/null`. `setup.sh` itself waits for eth1 to exist (`while ! ip link show eth1 ...`), because containerlab wires lab links in after the container starts. That keeps all addressing in one script instead of splitting it into `exec:`.
- **MTU:** containerlab links default to MTU 9500. Any lab about MTU, tunnels or fragmentation must set `mtu 1500` on its links explicitly, or overhead never bites.
- **Configs:** labs are runtime state, not config files. The starting state (guided) or blank slate (challenge) is `configs/<node>/setup.sh`, bound to `/lab/setup.sh`. Solutions are `solution/<node>/solution.sh` plus `solution.mdx`; an observation lab has only `solution.mdx`. nftables rulesets are written by the learner (or `solution.sh`) as a file under `/root` and loaded with `nft -f`. Docker adds a `table ip nat` inside every container on a user-defined network (its DNS resolver redirect to 127.0.0.11), so labs never use `flush ruleset`: rulesets start with `destroy table <family> <name>` for their own tables, and NAT lives in a table of its own (`ip edge_nat`).
- **`tasks.yaml`:** checks pipe native JSON (`ip -j`, `bridge -j`, `nft -j`, `tc -j`) through `jq` into `{"value": ...}` and assert on `$.value`, matching the other Linux-based labs (Network+). Tools without JSON (`ss`, `conntrack`, `ping`, `wget`) are wrapped the same way, e.g. `ss -Htln 'sport = :5201' | wc -l | jq '{value: .}'`. Firewall and NAT reachability uses BusyBox `wget -qO- -T 3` against `httpd` (from `busybox-extras`), mapped to `allowed`/`blocked`, or piped through `jq -R` when the page content proves which server answered. Reachability: `ping -c1 -W2 ... && echo '{"value":"reachable"}' || echo '{"value":"unreachable"}'`. Plain ping is safe because every node's management default route is deleted at boot; add `-I <lab interface>` only where replies return on the same interface (with asymmetric routing, a socket bound by `-I` never sees replies arriving elsewhere, as `linux-host-as-router` shows). Guard objectives ("still works") may pass in the starting state; every objective describing new work must fail there. Every new JSON path is confirmed on a live deploy on both verified platforms before a lab is published.
- **Diagrams:** `<ASTopology nodeShape="router">` for host and node layouts (with `groups` boxing the namespaces inside a host), `<HierarchyTree>` for the netfilter hook order and the routing policy database, `<MessageTimeline>` for queueing and bursts. The packet path (1.2) may justify a new diagram component; decide when authoring it.

## Open questions

- **Platform coverage.** The spike passed on Colima (kernel 6.8.0-50, aarch64) and native Linux (Ubuntu 24.04, kernel 6.8.0-147, x86_64). **Deferred by decision:** Docker Desktop for Mac (LinuxKit kernel) and WSL2 are not being tested for now, so labs are built against the two verified platforms. Until those platforms are tested, a learner on them may hit a missing kernel feature. Lab troubleshooting sections should name the kernel module a lab depends on, so such a failure is recognizable. Revisit if learners report problems.
- **Bonding.** LACP negotiated and failed over on native Linux, between a node and a namespace inside it. Confirm it between two containerlab nodes, and on Colima, when authoring 5.2.
- **Phasing.** About 28 units. Ship Modules 1-3 first, then 4-6.
