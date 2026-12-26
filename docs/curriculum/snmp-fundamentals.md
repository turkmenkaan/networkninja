# Path: SNMP Fundamentals

> Goal: take a learner from "why does a network even need a management protocol" to confidently polling devices with SNMPv2c, reading the right objects out of the MIB tree, locking access down with SNMPv3 (auth + privacy), and receiving traps — all hands-on with a standalone net-snmp manager and agent.

- **Prerequisites for the path:** comfort with IP addressing, subnets, and a Linux shell. No prior network-management or routing-protocol experience is assumed. Pairs naturally with (but does not require) the BGP and OSPF Fundamentals paths.
- **Network OS:** net-snmp (a manager node running the `snmp*` client tools + `snmptrapd`, and agent node(s) running `snmpd`). This is the first non-FRR path; the exact image tag is chosen and verified against the registry at authoring time.
- **Module rhythm:** theory → guided practice → blank-slate `challenge` capstone.
- **Out of scope (future "SNMP Monitoring/Operations" path):** wiring SNMP into a monitoring stack (Prometheus `snmp_exporter` + Grafana, or Zabbix), SNMP-over-TLS/DTLS, write-heavy `SET` provisioning workflows, vendor enterprise MIBs and MIB compilation at scale, and RMON. This path teaches the protocol itself against a clean net-snmp manager/agent.

Legend: `L` = lesson · `G` = guided lab · `C` = challenge lab

---

## Module 1 — SNMP Foundations

*Before touching a device: what SNMP is, the manager/agent model, how data is named in the MIB tree, and the version landscape. Conceptual, closing with a pure-observation lab.*

**Learning objectives:** explain why managing many devices needs a protocol and where SNMP fits in network operations; describe the manager/agent/MIB architecture and the poll-vs-trap model; read and navigate OIDs and MIB names; contrast SNMP v1, v2c, and v3 and the role (and weakness) of community strings.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 1.1 | `snmp-why-snmp-exists` | L | — | Why managing many devices by hand does not scale; the manager/NMS vs the agent; the polling model; poll vs trap; where SNMP sits in monitoring and observability. |
| 1.2 | `snmp-manager-agent-and-pdus` | L | — | Architecture: manager, agent, MIB. UDP 161 (polls) and 162 (traps). PDU types: GET, GETNEXT, GETBULK, SET, RESPONSE, TRAP/INFORM, and the request-response flow. |
| 1.3 | `snmp-oids-and-mibs` | L | — | The OID tree (iso.org.dod.internet.mgmt.mib-2), dotted-numeric OIDs vs MIB names, sysDescr / sysUpTime / sysName, scalar vs tabular objects, and what a MIB module is. |
| 1.4 | `snmp-versions-and-communities` | L | — | v1 vs v2c vs v3 at a glance; community strings as weak plaintext auth (read-only vs read-write); what v2c added (GETBULK, better errors); why v3 exists. |
| 1.5 | `lab-environment-setup` | L | — | (Reused from the BGP path.) Install Docker and Containerlab so the labs run locally. Prerequisite for every lab below. |
| 1.6 | `snmp-observe-a-walk` | G | guided | A pre-configured agent + manager boot **ready**. Learner tours the MIB: `snmpget` sysDescr, `snmpwalk` the system tree, `snmpwalk` the interface table — pure observation, no config changes. |

---

## Module 2 — Polling with SNMPv2c

*First real configuration. Turn on an agent, then GET, WALK, and BULKWALK the data a monitoring system actually cares about.*

**Learning objectives:** enable an SNMPv2c agent with a read-only community; choose the right operation (GET vs GETNEXT vs WALK vs BULKWALK) for a task; query by numeric OID and by MIB name and control output format; read the interface table and interpret counters.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 2.1 | `snmp-enable-the-agent` | G | guided | Configure `snmpd.conf` on the agent: a read-only community (`rocommunity`), sysLocation and sysContact. Verify from the manager with `snmpget sysName.0`. |
| 2.2 | `snmp-get-walk-bulk` | G | guided | GET vs GETNEXT vs WALK vs BULKWALK in practice with `snmpget` / `snmpgetnext` / `snmpwalk` / `snmpbulkwalk`; numeric OIDs vs names; the `-O` output options. |
| 2.3 | `snmp-interface-table` | G | guided | The community starts limited to a VACM view of the system group; widen it to ifTable (`.1.3.6.1.2.1.2`) and ifXTable (`.1.3.6.1.2.1.31`). Find eth1 by ifIndex, read ifOperStatus and the octet counters, turn two samples into a rate, and see why 64-bit ifHC counters and ifHighSpeed exist. |
| 2.4 | `snmp-polling-capstone` | C | challenge | **Blank slate:** stand up `snmpd` with a read-only community that exposes the system and interface MIBs, and prove the manager can read sysName and a live interface counter. |

---

## Module 3 — Securing SNMP with v3

*Community strings travel in clear text. Replace them with the User-based Security Model: authentication and privacy.*

**Learning objectives:** explain the v3 User-based Security Model (USM) and the three security levels; describe authentication (SHA) and privacy (AES) and the role of the engine ID; configure a v3 user and query at the right security level; argue why v3 replaces v2c for any exposed network.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 3.1 | `snmp-v3-security-model` | L | — | USM; the three security levels (noAuthNoPriv, authNoPriv, authPriv); auth (SHA) and priv (AES); the engine ID; why v3 beats community strings. |
| 3.2 | `snmp-configure-v3-user` | G | guided | Create a v3 authPriv user (SHA + AES) on the agent; query it from the manager with `-v3 -l authPriv -a SHA -x AES`; see each failure's signature (unknown user, authorizationError, authentication failure, timeout on a wrong privacy key); compare v2c and v3 on the wire with tcpdump. |
| 3.3 | `snmp-v3-capstone` | C | challenge | **Blank slate:** configure a v3 authPriv user and remove v2c access; prove an authPriv query succeeds and that a wrong-credential or lower-security-level query is rejected. |

---

## Module 4 — Traps & Notifications

*Polling asks; traps tell. Let the agent push asynchronous events and catch them on the manager.*

**Learning objectives:** contrast traps and informs and the polling model; describe the common standard notifications; configure an agent to send notifications to a manager; run a trap receiver and confirm a notification arrived.

| # | id | type | mode | What it covers |
|---|-----|------|------|----------------|
| 4.1 | `snmp-traps-and-informs` | L | — | Asynchronous notifications; trap vs inform (acknowledged); UDP 162; `snmptrapd`; common notifications (coldStart, linkDown / linkUp, authenticationFailure). |
| 4.2 | `snmp-receive-a-trap` | G | guided | Accept a trap community in `snmptrapd.conf`, point the agent at the manager (`trap2sink`, `authtrapenable`), and catch nsNotifyRestart, authenticationFailure, a hand-sent `snmptrap`, and an acknowledged `snmpinform` in the trap log. |
| 4.3 | `snmp-monitoring-capstone` | C | challenge | **Path capstone, blank slate:** an agent polled only over SNMPv3 authPriv and sending v2c traps to the manager; the manager polls an interface counter, and shutting and restoring the agent's spare eth2 port produces a linkDown and a linkUp in the trap log. Link traps need their own internal monitor user and explicit `monitor -u` lines. |

---

## SNMP lab conventions

These are the deltas from the BGP/FRR lab pattern documented in `.claude/skills/network-ninja-module-creator/SKILL.md`. All eleven labs in this path follow them, and each was verified with a real `containerlab deploy` (containerlab 0.83.0): its checks fail on the starting config and pass on the solution.

- **Image:** plain `alpine:3.22` (a verified tag) for both roles. No public net-snmp image was pinned; each node installs packages with `apk add --no-cache` at boot: `net-snmp` (snmpd and snmptrapd, 5.9.4) and `net-snmp-tools` (the `snmp*` clients), plus `jq` on `nms` for the `tasks.yaml` wraps (and `tcpdump` in `snmp-configure-v3-user`). This needs internet access from the containerlab management network; a pre-baked image would remove that dependency.
- **Nodes / addressing:** `nms` (manager) and `agent` on a management LAN `10.0.0.0/24` on eth1: nms `10.0.0.10`, agent `10.0.0.11`. `snmp-monitoring-capstone` adds an unaddressed `eth2` link for the learner to shut and unshut.
- **eth1 addressing goes in `exec:`, not `cmd:`.** Containerlab wires the veth in after the container starts, so `ip addr add ... dev eth1` in `cmd:` races link creation. `exec:` runs once the links exist.
- **`configs/` layout:** no FRR `daemons` file and no `frr.conf`. `configs/agent/snmpd.conf` binds to `/etc/snmp/snmpd.conf`, and in trap labs `configs/nms/snmptrapd.conf` binds to `/etc/snmp/snmptrapd.conf`. Guided configs carry base config plus `# TODO:` markers; challenge configs are comments only (or, in `snmp-v3-capstone`, the insecure config to replace). Solutions live in `solution/agent/` and `solution/nms/`.
- **Process startup:** `cmd:` runs the daemon in the foreground as the container's main process: `snmpd -f -Lo -C -c /etc/snmp/snmpd.conf` on the agent and, in trap labs, `snmptrapd -f -Lf /var/log/snmptrapd.log -C -c /etc/snmp/snmptrapd.conf` on nms. Always `-C -c`: a bare `-c` is read *in addition to* the default search path, which already contains `/etc/snmp/snmpd.conf`, so every directive would apply twice (each `trap2sink` sends every trap twice). A `[ -f ... ]` guard before the daemon fails loudly if the bind mount didn't land (Docker silently substitutes an empty directory, e.g. on macOS outside the shared home directory).
- **Changing config:** learners edit the file inside the container (`vi`, or a heredoc append) and reload with `pkill -HUP snmpd` / `pkill -HUP snmptrapd`. Never `docker restart` a node: that drops its containerlab links. Known reload quirks in net-snmp 5.9.4: removing a `createUser` line doesn't delete a user from the running daemon, and `linkUpDownNotifications yes` fails on reload (`You must specify a default user name using the agentSecName token`), so `snmp-monitoring-capstone` uses explicit `notificationEvent` + `monitor -S -u <user>` lines instead.
- **`tasks.yaml`:** `display_command` is the learner-facing `docker exec -it clab-<lab>-nms ...` (human-readable). `check.command` runs on `nms` and wraps net-snmp text as JSON with jq: `snmpget -Oqv ... | jq -R '{value: .}'` for values, `jq -R '{value: tonumber}'` for counters, `(... && echo accepted || echo rejected) | jq -R '{value: .}'` for "must not answer" checks, `2>&1 | jq -R -s '{value: .}'` to assert on v3 error messages, and `grep -c ... /var/log/snmptrapd.log | jq -R '{count: tonumber}'` for traps. eth1's ifIndex is the kernel interface index and changes on every deploy, so checks look it up by walking `ifDescr` first.
- **Diagrams:** `<ASTopology nodeShape="router">` for the manager/agent layout, `<HierarchyTree>` for the OID tree and the SNMPv3 message anatomy, `<MessageTimeline>` for poll-vs-trap and notification traffic.
