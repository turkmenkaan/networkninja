# Plan: Lab Console (interactive UI for running Containerlab labs)

> **Status: APPROVED. Phases 0 to 3 are built in [`lab-agent/`](../../lab-agent/README.md) and `web/src/components/lab-console/`; the agent image is not published yet, and phase 4 is next.** Decisions locked 2026-12-25: Go agent, shipped as a
> Docker container, FRR nodes open straight into `vtysh`, free for local labs. Local-only first; designed so the same UI
> becomes the front end of the Tier 2 hosted labs
> ([`docs/architecture/tier2-cloud-labs.md`](../architecture/tier2-cloud-labs.md)).

## Goal

A browser page that shows a running lab's topology and, when you click a router (or
switch or host), puts you in a terminal on that node. Switching nodes keeps each node's
session and scrollback. Everything runs on the learner's machine for now: their Docker,
their containerlab, their containers.

Later, the same page drives a cloud sandbox instead of the local machine, with no UI
rewrite.

## The one design rule

Tier 2 already defines an **in-sandbox agent** (§4.3) that deploys the lab, serves
terminals, and runs grader `exec`s. Build that agent **now**, and run it locally.

```
Browser (Lab Console UI)
   │  one WebSocket + small REST API   ← the "agent protocol", the stable seam
   ▼
Lab agent ──► containerlab / docker on this machine      (now: local)
Lab agent ──► same, inside a per-session sandbox, reached
              through the control-plane WS proxy          (later: Tier 2)
```

The UI only ever talks the agent protocol. Local vs cloud is a different agent URL and
auth token, nothing more.

## What exists to reuse

| Piece | Where | Reuse |
|---|---|---|
| Lab definitions | `content/units/*/topology.clab.yml` (44 labs; images `frrouting/frr:v8.4.1`, `alpine:3.22`) | Source of nodes and links |
| Container naming | `clab-<lab-name>-<node>` (comment in every topology) | Agent maps node to container |
| Node glyphs | `web/src/components/diagrams/ASTopology.tsx` (`router` / `switch` / `host` shapes) | Basis for the clickable canvas |
| Checks | `tasks.yaml` (read-only command, parse, assert) | "Check my work" button later, same as the Tier 2 grader |
| Runtime sizing | `meta.yaml runtime:` | Shown in the UI; Tier 2 sizing |

## Components

### 1. Lab agent (new, `lab-agent/` in the repo)

A small Go daemon, shipped as a Docker image (`networkninja/lab-agent`). Go gives one
static binary that also drops straight into the Tier 2 sandbox image, and matches
containerlab's own toolchain. The protocol is plain JSON over WS; its shape is defined
once as a JSON Schema and the UI's TypeScript types are generated from it, so the two
sides can't drift. A Go test compares the agent's types with the same schema.

From phase 3 it runs the way containerlab's own container image is run:

```
docker run --rm -it --privileged --network host --pid host \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /var/run/netns:/var/run/netns \
  -v "$PWD":"$PWD" -w "$PWD" \
  networkninja/lab-agent
```

`--network host` lets it bind `127.0.0.1` on the host; the privileged flags and netns
mount are only needed for phase 3 deploy/destroy. Discovery and terminals need just the
Docker socket and, for links, a read-only mount of the labs directory at the same path;
phase 1 runs with every capability dropped. The containerlab binary joins the image in
phase 3, at a pinned version.

- **Discover:** the labels containerlab puts on its containers (`containerlab`,
  `clab-node-name`, `clab-node-kind`, `graph-*`) give labs, nodes and positions, and
  Docker events tell when they change, so `containerlab inspect` is not needed. Links
  are not in the labels: parse the file named by the `clab-topo-file` label. If the agent
  cannot read it, the answer says so.
- **Deploy / destroy (phase 3):** `containerlab deploy -t …` / `destroy` for a unit
  shipped from the site's lab bundle (`/api/units/[id]/lab`).
- **Terminals:** one TTY exec per (lab, node) through the Docker Engine API (Go SDK
  `github.com/moby/moby/client`, the successor of `github.com/docker/docker/client`:
  `ExecCreate` with `TTY: true` + `ExecAttach`; resize via `ExecResize`), no `docker` CLI or
  PTY library needed. Shell by image: FRR → `vtysh` (decided; a bash toggle can come
  later), everything else → `sh`. A session outlives the connection: a ring buffer
  (256 KiB) replays recent output on reattach, and a session nobody is attached to ends
  after 10 minutes.
- **Two tabs on one node** share its session: the first tab types and sets the size, the
  others watch until it leaves or their user clicks "Type here instead".
- **Session cleanup:** closing the stream does not end an exec, and Docker has no API to
  kill one. Each session's processes carry an environment marker with the agent's ID; the
  agent kills them by that marker, and at startup removes those of agents that no longer
  run. This needs `sh`, `tr`, `grep` and `cat` in the node.
- **Exec (phase 3):** run one non-interactive command on a node and return stdout, the
  exact `provider.exec` the Tier 2 grader needs.

Security (it can `docker exec`, which is effectively root):
- Listen on `127.0.0.1` only.
- Random token generated at start, printed in the URL it logs. The page trades it for a
  cookie, so it does not stay in the address bar; every request needs one of the two.
- Check the `Origin` and `Host` headers (blocks DNS-rebinding from other sites).
- Only nodes of containerlab-managed labs (`clab-` containers with clab labels) are reachable.

### 2. Agent protocol (`lab-agent/protocol/`; the web app consumes it from phase 2)

REST: `GET /labs`, `GET /labs/:lab` (nodes, kinds, images, state, links, positions),
`POST /labs` (deploy unit), `DELETE /labs/:lab`, `GET /labs/:lab/tasks`, `POST
/labs/:lab/nodes/:node/exec`.

WebSocket: **one multiplexed connection** with channel ids (`term.open {lab,node}`,
`term.data`, `term.resize`, `term.takeover`, `term.close`, `term.status`, `term.closed`, `lab.state`, `lab.operation`). One connection, not one per
node, because Tier 2 traffic passes through the control-plane proxy and one
authenticated socket per session is simpler to authorize and meter.

### 3. Lab Console UI (React, lives in `web/`)

- **Topology canvas:** SVG built from the agent's lab description, using the
  ASTopology glyphs. Clicking a node opens or focuses its terminal. Each node shows live
  state (running, stopped, starting) and the selected node is highlighted.
- **Layout:** containerlab's own node labels (`graph-icon`, `graph-posX`, `graph-posY`)
  as the source of truth, so positions live in `topology.clab.yml`; automatic layout as
  a fallback for labs without them. The fallback already draws all current labs without
  overlaps, so add labels only where a lab needs a particular picture.
- **Terminal pane:** `xterm.js` with the fit addon; tabs mirror the canvas selection;
  copy and paste, resize, reconnect banner if the agent drops.
- **Side panel (phase 3):** the unit's objectives from `tasks.yaml` with a "Check" button
  that calls agent `exec`. In local mode results stay in the page: it is
  another origin than the website, so it cannot write the progress there. In Tier 2 they become server-authoritative.

**Where the UI is served from:** `npm run build:console` in `web/` bundles the components
into the agent, and in v1 the agent serves the built UI at
`http://localhost:<port>`. Reason: an `https://` site talking to `localhost` runs into
browsers' Private Network Access and mixed-content rules, which differ by browser. Same
React components, mounted later inside the website for Tier 2 (where the agent is
reached through the proxy over `wss://`, so the problem goes away).

## Phases

| Phase | Deliverable | Done when |
|---|---|---|
| **0. Spike** (≈1 day) | Go agent in a container + xterm.js page + Docker exec API into one FRR node of `bgp-ebgp-peering` | Typing `show ip bgp summary` in the browser works |
| **1. Agent MVP** | Discover labs, multiplexed WS, PTY per node with replay, token and Origin checks | Two browser tabs can't hijack each other; a wrong-origin request is refused |
| **2. Console UI** | Clickable topology, terminal tabs synced to canvas, node state dots, layout from clab labels | Switch r1 → r2 → r1 and r1's scrollback is intact, on 3 real labs (BGP, Network+ switching, SNMP) |
| **3. Lab lifecycle + checks** | Deploy/destroy a unit from the console; objectives panel running `tasks.yaml` via `exec`; "Open in Lab Console" link on lab unit pages | A learner goes from unit page → running lab → all checks green without leaving the browser |
| **4. Tier 2 handoff** | Mount the same UI in the website; agent behind the control-plane WS proxy | Covered by Tier 2 build sequence §9 steps 2–3 |

## Platform note

Containerlab needs Linux. On macOS (the current dev machine) labs run inside a Linux VM
(the SNMP labs were verified on an aarch64 Linux VM). The agent runs **where Docker and
containerlab run**, i.e. inside that VM, with its port forwarded to the Mac. Shipping it
as a container makes this the same one `docker run` line on both; the install docs only
add the port-forward step for "macOS + VM" (Colima forwards the port by itself).

## Decisions (locked 2026-12-25)

1. **Agent language: Go.** One static binary for local and the Tier 2 sandbox; UI types
   generated from the protocol's JSON Schema.
2. **Distribution: Docker container** with the Docker socket mounted (plus privileged,
   host network/PID and netns for deploy).
3. **FRR nodes open straight into `vtysh`.** Bash access can be added later.
4. **Free for local labs.** Hosted (Tier 2) labs remain the paid feature.
