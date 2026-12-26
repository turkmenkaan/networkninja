# Linux Networking Stack: lab verification

Each lab is deployed for real with containerlab on both verified platforms, and its `tasks.yaml` checks are run against the live nodes. Platform details are in `linux-networking-spike.md`:

- **Colima:** macOS host, aarch64, kernel 6.8.0-50, containerlab 0.83.0 (run from its Docker image, with `--ipv4-subnet 172.31.99.0/24` to avoid a local network clash).
- **Native Linux:** Ubuntu 24.04, x86_64, kernel 6.8.0-147, containerlab 0.76.0, default settings.

Lab files were deployed unchanged on both platforms.

## Module 1

### linux-observe-a-host (observation lab)

Boots fully configured, so every check should pass right after boot.

| Check | Colima | Native Linux |
|---|---|---|
| h1-eth1-address (`10.0.0.1/24`) | PASS | PASS |
| h1-no-default-route (`0`) | PASS | PASS |
| h1-route-to-h2-lan (`10.0.0.2 dev eth1`) | PASS | PASS |
| h2-lan-address-is-local (`local`) | PASS | PASS |
| h1-reaches-h2-lan (`reachable`) | PASS | PASS |
| h2-iperf3-listening (`1`) | PASS | PASS |

Colima was deployed twice, once while authoring and once fresh from the final files. Both runs passed 6/6.

**Walkthrough claims confirmed on the live lab:**
- `ip route get 8.8.8.8` answers `RTNETLINK answers: Network unreachable` once the management default route is deleted, and a failed ping raises `IpOutNoRoutes` in `nstat`.
- `ip -br link` shows `gre0`, `gretap0`, `erspan0` and `tunl0` (DOWN) on both platforms. That is because the host kernels had GRE and IPIP loaded, so the lab text says they *may* appear.
- `net.ipv4.ip_forward` reads `1` inside the nodes on both platforms.
- Pinging `ff02::1` out eth1 creates an IPv6 neighbour entry for h2's link-local address.
- Docker's embedded DNS listens on `127.0.0.11` in every node, as the `ss` step explains.
- `ip monitor` reports address and local-route changes inside a node (used in `linux-iproute2-model`).

The three Module 1 lessons have no lab. Their example output was taken from this lab's live nodes.

## Module 2

Each guided and challenge lab was checked in four steps on both platforms:
1. Deploy the lab.
2. Run every check on the starting state. Each one must FAIL.
3. Apply `solution/<node>/solution.sh`.
4. Run every check again. Each one must PASS.

The lesson `linux-network-namespaces` has no lab. Its outputs were captured in a throwaway privileged `alpine:3.22` container: the namespace inode IDs, the BusyBox `nsenter` applet, and the fact that a new namespace has only `lo`, which is DOWN.

| Lab | Colima start | Colima solution | Native start | Native solution |
|---|---|---|---|---|
| linux-veth-pairs | 6/6 FAIL | 6/6 PASS | 6/6 FAIL | 6/6 PASS |
| linux-bridge-by-hand | 5/5 FAIL | 5/5 PASS | 5/5 FAIL | 5/5 PASS |
| linux-build-docker0 (challenge) | 7/7 FAIL | 7/7 PASS | 7/7 FAIL | 7/7 PASS |

**Negative tests (linux-build-docker0, native Linux).** Each was run on the solved lab:
- `net.ipv4.ip_forward=0` on h1: only `h1-forwarding-on` and `c1-reaches-h2` fail.
- h2's `172.17.0.0/16` route deleted: only `h2-route-back` and `c1-reaches-h2` fail.
- In the second case, `tcpdump -ni eth1 icmp` on h2 shows echo requests from 172.17.0.2 arriving and no replies leaving (Colima). This backs the lab hint.

**Walkthrough outputs.** Each walkthrough was re-run verbatim on a fresh Colima deploy, and the text was corrected to match what the kernel actually prints:
- A veth whose peer is down shows state `DOWN` with flags `NO-CARRIER,...,UP`, not `LOWERLAYERDOWN`.
- A bridge with no ports reports `UNKNOWN`. It turns `UP` once a port is up.
- `ip route add default via 192.168.10.1` before the interface has an address fails with `Error: Nexthop has invalid gateway.`
- Pinging `ff02::1` out a veth gets two answers per sequence number: the sender's own link-local address, and the peer. The summary line counts the extra answers as `+1 duplicates`. No `(DUP!)` marker is printed.
- The bridge `ageing_time` reads `30000` in `ip -d -j link show` (hundredths of a second, so 300 s).
- With tcpdump on ns2's port, ns1's ARP broadcast to ns3 floods to ns2, while the unicast ICMP between ns1 and ns3 never appears there. IPv6 router solicitations (multicast) are also flooded, and the gateway's ARP for ns2 is ns2's own traffic.
- Deleting one namespace removes the peer veth in the other within a second.
- `ip` parses a device named `a` as the keyword `address` (`"netns" is invalid lladdr`). That is why the labs use descriptive names.

**Platform notes:**
- Native Linux has `br_netfilter` loaded (Docker loads it), and `/proc/sys/net/bridge` exists inside the nodes. Colima has neither.
- Bridged traffic worked on both, because the nodes have no iptables rules.
- Namespaces created inside a node inherit `net.ipv4.ip_forward=1`. That is why the challenge's setup script sets it to 0.

## Module 3

Same procedure as Module 2 on both platforms: deploy, run every check on the starting state, apply `solution/<node>/solution.sh`, then run every check again.

| Lab | Colima start | Colima solution | Native start | Native solution |
|---|---|---|---|---|
| linux-host-as-router | 5/5 FAIL | 5/5 PASS | 5/5 FAIL | 5/5 PASS |
| linux-source-based-routing | 3 FAIL + guard PASS | 4/4 PASS | 3 FAIL + guard PASS | 4/4 PASS |
| linux-routing-capstone (challenge) | 7/7 FAIL | 7/7 PASS | 7/7 FAIL | 7/7 PASS |

The guard objective `guest-reaches-staff` passes on the starting state by design ("still works").

**Negative tests (native Linux):**
- `linux-source-based-routing` trap state: the rule and isp_b's default route are present, but the LAN routes are not. Only the guard fails, and gw's `TcpExtIPReversePathFilter` counts the drops.
- `linux-routing-capstone`, "lazy" solution: both policy tables built without the LAN routes. Only `guest-reaches-staff` fails.

**Behaviour confirmed on live nodes (Colima unless noted):**
- With forwarding off, a router drops transit packets and counts them in `IpInAddrErrors` (one per ping).
- Under strict `rp_filter`, a host with no route back to a source drops the incoming request itself (`TcpExtIPReversePathFilter`). It never tries to reply.
- Asymmetric return path (server replies via the backup link): strict mode drops every request. Setting `conf.eth1.rp_filter=2` with `all=1` fixes it. With `eth1=0` and `all=1`, drops continue; with `all=0` they stop. The effective value is the higher of the two.
- In the asymmetric state, `ping -I eth1` fails while plain `ping` works, because the bound socket never sees replies arriving on eth2. That's why this path's reachability checks use plain ping (the management default route is deleted at boot).
- Policy-routing trap: guest's traffic to staff exits via isp-b (traceroute hop 2 = 100.64.2.1). With strict rp_filter it is dropped silently on return. With `rp_filter=0` it loops between gw and isp-b until TTL expiry (`From 100.64.2.1 ... Time to live exceeded`; traceroute alternates 192.168.2.1 / 100.64.2.1).
- Both fixes work: LAN routes copied into the table, or `ip rule add to 192.168.0.0/16 lookup main priority 100`.
- Strict rp_filter passes replies to a policy-routed LAN arriving on its own uplink (capstone: guest via isp-b with `all.rp_filter=1`).
- Alpine keeps table names in `/usr/share/iproute2/rt_tables`, and `/etc/iproute2/rt_tables.d/*.conf` adds names. An unknown name fails with `table id value is invalid`.

**Lesson outputs** (`linux-routing-tables`, `linux-policy-routing`): captured in throwaway privileged `alpine:3.22` containers.
- Longest-prefix match, metrics, `scope`/`src`, `ip -6 route`, and `Nexthop has invalid gateway`.
- Route types, locally: blackhole → `connect: Invalid argument`, unreachable → `Host is unreachable`, prohibit → `Permission denied` from `ip route get`, but ping prints `Do you want to ping broadcast?`.
- Route types, forwarded through a router namespace: blackhole is silent, unreachable gives `Destination Host Unreachable`, prohibit gives `Packet filtered`.
- The VRF example (`[l3mdev-table]` rule at 1000, and the same address resolving differently inside and outside the VRF) was captured on the native Linux host. VRF stays concept-only.

**Walkthroughs** for `linux-host-as-router` and `linux-source-based-routing` were re-run verbatim on fresh Colima deploys. Every output in the text matches, apart from per-host values (MACs, timings, counter totals); the two counter values in the router lab were corrected to what two pings produce.

## Module 4

Same procedure on both platforms: deploy, run every check on the starting state, apply `solution/<node>/solution.sh`, then run every check again.

| Lab | Colima start | Colima solution | Native start | Native solution |
|---|---|---|---|---|
| linux-stateful-firewall | 3 FAIL + 3 guards PASS | 6/6 PASS | 3 FAIL + 3 guards PASS | 6/6 PASS |
| linux-snat-and-dnat | 4/4 FAIL | 4/4 PASS | 4/4 FAIL | 4/4 PASS |
| linux-edge-gateway-capstone (challenge) | 6 FAIL + 2 guards PASS | 8/8 PASS | 6 FAIL + 2 guards PASS | 8/8 PASS |

Guards pass on the starting state by design: with no firewall everything is reachable. In the firewall lab, `outside-reaches-website`, `inside-reaches-fw-mgmt` and `inside-reaches-outside` are guards; in the capstone, `lan-reaches-dmz-admin` and `lan-reaches-gw-mgmt`.

**Negative tests (Colima):**
- `linux-stateful-firewall` without `ct state established,related accept` in forward: only `inside-reaches-outside` fails. client's fetch of the website still works, because web's replies (eth2 to eth1) are accepted by the inside-to-outside rule. The walkthrough says so.
- `linux-edge-gateway-capstone` with the published-service forward rule matching the public address (`ip daddr 203.0.113.2`) instead of the translated one: loads cleanly, and only `website-published` fails.
- `linux-edge-gateway-capstone` without masquerade: only `lan-reaches-internet` and `dmz-reaches-internet` fail.

**Behaviour confirmed on live nodes:**
- Docker adds a `table ip nat` inside every container on a user-defined network (Colima and native): `DOCKER_OUTPUT`/`DOCKER_POSTROUTING` chains redirecting DNS for 127.0.0.11, headed `# Warning: table ip nat is managed by iptables-nft, do not touch!`. Containers on the default bridge have none. So the labs use `destroy table` for their own tables instead of `flush ruleset`, and NAT lives in `ip edge_nat`; after the firewall solution, both tables exist and name resolution still works.
- That Docker table also switches conntrack on in the lab nodes: failed attempts before any learner rule appear as `SYN_SENT [UNREPLIED]`. They keep their untranslated reply tuple after masquerade is added, which the NAT lab uses as a teaching point.
- `drop` shows as `wget: download timed out`; with no DNAT match, `wget` gets `Connection refused` from gw itself.
- `nft monitor trace`: a monitor started before the trace rule is inserted prints `unknown rule handle 17` for it; inserted first, the rule prints in full. A dropped SYN ends with `policy drop`; an accepted one with the matching rule's `(verdict accept)`; replies match `ct state established,related accept`.
- The input-chain counter reads `packets 3 bytes 180` after one 3-second wget (SYN plus retransmissions), so the text says the count may differ.
- Masquerade keeps the source port when there's no collision (tcpdump on eth1 and eth3 shows the same port and sequence number). DNAT keeps the real client source (tcpdump on srv).
- Error texts: missing chain → `Error: Could not process rule: No such file or directory`; missing table → `Error: No such file or directory; did you mean table 'filter' in family inet?`.

**Lesson outputs** (`linux-netfilter-hooks`, `linux-conntrack`): captured in throwaway privileged `alpine:3.22` containers on the default bridge.
- `iptables -V` reports `iptables v1.8.11 (nf_tables)`, and an `iptables -A INPUT` rule appears in `nft list ruleset` as `table ip filter` / `chain INPUT`.
- `conntrack -E` across one HTTP request and one ping: SYN_SENT (120 s), SYN_RECV (60), ESTABLISHED (432000) with `[ASSURED]`, CLOSE_WAIT, LAST_ACK, TIME_WAIT (120); ICMP NEW then UPDATE (30 s). A UDP exchange shows `[UNREPLIED]`.
- `conntrack -L` stays empty in a fresh namespace until a rule needs tracking (`ct state` loaded).
- Timeouts: tcp established 432000, tcp time_wait 120, udp 30, udp stream 120, icmp 30. `nf_conntrack_max` = 65536 on both hosts; writing it from a container gives `Permission denied`.
- `conntrack -L -n` / `-g`, `conntrack -C` and `conntrack -S` outputs were captured on the NAT lab's gw.

**Walkthroughs** for `linux-stateful-firewall` and `linux-snat-and-dnat` were re-run verbatim on fresh Colima deploys (the firewall files were extracted from `content.mdx` and piped to fw unchanged; loading the second file twice works). Outputs match apart from per-run values (ports, sequence numbers, timers, MACs); the walkthrough examples were aligned to those runs.
