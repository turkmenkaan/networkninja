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
