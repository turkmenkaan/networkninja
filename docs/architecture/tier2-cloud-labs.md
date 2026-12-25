# Tier 2 — Cloud-Hosted Lab Environment (Architecture)

Second-phase design for the "one-click, in-browser" hosted lab, referenced as **Tier 2**
in [`docs/PLAN.md`](../PLAN.md). Tier 1 (content site + downloadable `.clab.yml`, learner
runs Containerlab locally) is the current product. This document designs the compute layer
that lets a learner click **Start Lab** and get a real, isolated, running topology in the
browser — with a web terminal, the topology view, and live-graded objectives.

Guiding constraint from the plan: **"architect so Tier 2 is an addition, not a rewrite,"**
and **"content first, compute last — don't build the runner until real labs exist and there
are users."** Nothing here is built until demand justifies the compute spend. This is the
design so that, when that day comes, it slots onto the existing Tier 1 schema without a
migration.

---

## 1. Why this is a hard problem (threat model first)

Containerlab's workload is *itself* privileged. Bringing up a topology requires Docker plus
root to create network namespaces, veth pairs, and bridges (`CAP_NET_ADMIN`, `CAP_SYS_ADMIN`),
and the node containers (FRR, SR Linux) run privileged too. A hosted lab therefore hands an
**untrusted user something very close to root inside a Docker-capable environment.**

Consequences that shape every decision below:

- A shared Docker daemon is an instant host escape — **ruled out**.
- User-space kernel sandboxes (gVisor/`runsc`) can't support the netlink/veth/bridge and
  nested-privileged operations Containerlab needs — **ruled out**.
- The isolation boundary must be **a separate kernel per session** (hardware/KVM virtualization),
  not container namespaces.

## 2. Isolation decision — kept open, behind one seam

The isolation *class* is settled: **VM-based (KVM), one sandbox per session.** The specific
*mechanism* is deliberately left as two supported options; both sit behind a single
`SandboxProvider` interface (§4.2) so the rest of the system doesn't care which is running.

| Option | What it is | Isolation | Cold start | Density / cost | Ops surface |
|---|---|---|---|---|---|
| **A. Pre-warmed full cloud VMs** | One small cloud VM per session, drawn from a warm pool | KVM (separate kernel) | 30–60s cold, ~1s from warm pool | Low (whole VM per user) | Low — just a cloud API |
| **B. Firecracker microVMs** | Lightweight KVM microVM per session | KVM (separate kernel) | VM ~125ms; lab-ready in seconds (image/container startup dominates) | High | High if self-hosted (needs bare metal / `/dev/kvm`); Low if rented (Fly-style machines) |

Both give **identical isolation strength** — the trade is density/economics vs. operational
burden, not safety.

**Decision: support both, pick per deployment, defer the commitment.**

- **Bootstrap / self-hosted metal:** start with **Option A**. Simplest control plane, fastest
  path to first paying users, and it teaches the real workload shape (RAM per lab, boot time,
  idle patterns) before committing to a density-sensitive substrate.
- **Scale / rented microVMs:** move to (or start on) **Option B**. Same isolation, far better
  unit economics — and since the paid feature *is* compute, margins depend on density. If
  Firecracker is **rented** (Fly Machines and equivalents are Firecracker under the hood), the
  ops objection to starting there largely disappears, and you build the control plane once.

Nested virtualization is **not** required: the plan standardized on FRR + SR Linux, which are
pure containers, not KVM-wrapped `vrnetlab` images. If a future lab needs a KVM-in-guest image,
that reopens Option B's feasibility — another reason the image-licensing constraint in the plan
is load-bearing.

Full rationale for the A-vs-B ordering is captured in the conversation that produced this doc;
the short version: **rent Firecracker → start on B; run your own metal → start on A and migrate.**

## 3. Component overview

```mermaid
flowchart TB
  subgraph Browser
    UI[Lab session page<br/>terminal · topology · tasks]
  end

  subgraph ControlPlane[Control plane — trusted]
    API[Session API<br/>auth · quota · lifecycle]
    WSPROXY[WS/terminal proxy]
    GRADER[Grader orchestrator]
    DB[(Postgres / Supabase<br/>lab_sessions · progress)]
  end

  subgraph Provider[SandboxProvider — A: full VM · B: Firecracker]
    subgraph Sandbox[Per-session sandbox — UNTRUSTED]
      AGENT[in-sandbox agent<br/>clab deploy · ttyd · exec]
      CLAB[containerlab topology<br/>r1 r2 r3 ...]
    end
  end

  UI -- HTTPS --> API
  UI -- WSS terminal --> WSPROXY
  API --> DB
  API -- provision/destroy --> Provider
  WSPROXY -- auth/mTLS --> AGENT
  GRADER -- exec read-only checks --> AGENT
  GRADER --> DB
  AGENT --> CLAB
```

The trust boundary is the box: **everything inside the sandbox is user-controlled and
untrusted.** The control plane never trusts the sandbox for anything security- or
billing-relevant.

## 4. Components in detail

### 4.1 Control plane (new service)

The orchestrator and the only internet-facing trusted component. Responsibilities:

- **Entitlement:** is this user allowed to start a lab? (subscription flag / plan — reuses
  existing auth, §6).
- **Quota enforcement:** one active lab per user, global concurrency ceiling (a hard budget
  guardrail — protects your wallet), per-plan session-minute limits.
- **Provisioning:** allocate a sandbox via the `SandboxProvider` (warm-pool checkout or cold
  boot), tell it which lab topology to deploy.
- **Lifecycle:** drive the session state machine (§5), run idle/max-duration timers, tear down.
- **Terminal authorization + proxy:** mint short-lived, per-session credentials; proxy the
  browser WebSocket to the sandbox agent so the sandbox is **never directly internet-exposed**.
- **Grading orchestration:** on demand (or on objective-check), run `tasks.yaml` checks against
  the running nodes via the agent and write results (§4.4).
- **Persistence:** `lab_sessions` rows, and server-authoritative writes to `progress`.

Stateless where possible; session state lives in Postgres so the control plane can scale
horizontally and survive restarts without orphaning sandboxes (reconciliation loop reaps
sandboxes whose owning session is gone).

### 4.2 `SandboxProvider` abstraction (the key seam)

The single interface that makes the isolation decision deferrable and swappable:

```
interface SandboxProvider {
  provision(labSpec) -> SandboxHandle      // checkout warm / boot cold
  deploy(handle, topology.clab.yml)        // run `containerlab deploy`
  exec(handle, node, command) -> result    // read-only, for the grader
  attachTerminal(handle, node) -> wsTarget  // ttyd endpoint to proxy
  destroy(handle)                           // guaranteed teardown
  health(handle) -> status
}
```

- `FullVmProvider` (Option A) — cloud compute API + warm pool manager.
- `FirecrackerProvider` (Option B) — Firecracker/`firecracker-containerd` on metal, **or** a
  thin adapter over rented microVM machines.

Everything above this interface (control plane, grader, UI) is written **once**. This is the
"addition, not a rewrite" principle made concrete.

### 4.3 In-sandbox agent (runs inside the untrusted boundary)

A small daemon baked into the sandbox image. It mediates all access so the control plane never
needs a raw shell into the sandbox:

- Runs `containerlab deploy` for the lab's `topology.clab.yml` and reports readiness.
- Exposes a **web terminal (ttyd/Wetty over WebSocket)** scoped to the allowed lab nodes.
- Executes grader checks on request: run command on a node, return raw output/JSON.
- Health/heartbeat and last-activity reporting (feeds idle timeout).

Authenticated to the control plane with a **per-session token / mTLS**. Because it lives inside
the untrusted boundary, the control plane treats its *grading* output as advisory, not
adversarially trustworthy (§7).

### 4.4 Grader — reuses `tasks.yaml` verbatim

The same `tasks.yaml` that Tier 1 renders as a self-check checklist becomes the Tier 2
auto-grader — **zero rework**, exactly as the plan intends. A check is: run a read-only command
on a node → parse JSON → assert on a field.

```yaml
# unchanged from Tier 1
objectives:
  - id: session-established
    check:
      node: r1
      command: "vtysh -c 'show ip bgp summary json'"
      parse: json
      assert: { path: "$.ipv4Unicast.peers['10.0.0.2'].state", equals: "Established" }
```

Flow: control-plane grader → `provider.exec(node, command)` via agent → parse → evaluate the
~5 assert operators (`equals`, `contains`, `exists`, `greater_than`) → write objective results.

**Results land in the existing `progress.objectives` JSONB** (§6) — the same column the Tier 1
client already writes. The difference: Tier 2 writes are **server-authoritative** (service
role), not client-side.

Checks must stay **idempotent and read-only** (observe, never mutate) — already a Tier 1 rule.

### 4.5 Terminal + topology transport

- **Terminal:** browser ⇄ `wss://` ⇄ control-plane WS proxy ⇄ ttyd in sandbox. The proxy
  authorizes per session and hides the sandbox from the public internet.
- **Topology view:** rendered on the frontend from `topology.clab.yml` (static structure — the
  same source of truth as the lab definition). Optional enhancement: overlay live link/adjacency
  state derived from periodic grader-style reads. Static-first; live overlay is a later nicety.

## 5. Session lifecycle — the economic core

The plan calls session lifecycle **"the whole economic game."** It's modeled as an explicit
state machine with hard timers, because every running second costs money.

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> PROVISIONING: quota ok
  REQUESTED --> REJECTED: quota / entitlement fail
  PROVISIONING --> DEPLOYING: sandbox ready
  DEPLOYING --> RUNNING: clab deploy ok
  PROVISIONING --> FAILED
  DEPLOYING --> FAILED
  RUNNING --> IDLE_WARNING: no activity > idle_soft
  IDLE_WARNING --> RUNNING: activity resumes
  IDLE_WARNING --> TERMINATING: idle_hard reached
  RUNNING --> TERMINATING: max_duration reached
  RUNNING --> TERMINATING: user ends lab
  FAILED --> TERMINATING
  TERMINATING --> DESTROYED
  DESTROYED --> [*]
```

Guardrails (all enforced by the control plane, independent of isolation mechanism):

| Lever | Purpose |
|---|---|
| **Idle timeout** (soft warn → hard kill) | Reap abandoned sessions — the biggest silent cost |
| **Max hard duration** | Ceiling on any single session |
| **One active lab per user** | Prevents fan-out cost per user |
| **Global concurrency cap** | Absolute budget guardrail across all users |
| **Per-plan session minutes** | Ties compute spend to the paid tier |
| **Hard RAM/CPU caps per sandbox** | Enforced at the VM level; `meta.yaml runtime.est_ram_mb` sizes it |

`meta.yaml`'s existing `runtime:` block (`nodes`, `est_ram_mb`, `images`, `est_boot_seconds`) —
ignored in Tier 1 — is **consumed here** for sizing and warm-pool shaping.

## 6. Data model — extends the existing schema, no migration of Tier 1

Tier 1 already runs on Supabase (Postgres + Supabase Auth, RLS-scoped). Tier 2 adds one table
and reuses `progress`:

```sql
-- NEW: one row per lab session
create table public.lab_sessions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  unit_id          text not null,                 -- the lab unit
  provider         text not null,                 -- 'full_vm' | 'firecracker'
  sandbox_ref      text,                          -- provider-side handle
  state            text not null,                 -- state machine (§5)
  started_at       timestamptz,
  last_activity_at timestamptz,
  expires_at       timestamptz,                   -- max_duration deadline
  terminated_reason text,                         -- idle | max_duration | user | failed
  created_at       timestamptz not null default now()
);
alter table public.lab_sessions enable row level security;
-- learner may READ own sessions; all writes are server-authoritative (service role).
create policy "lab_sessions_select_own"
  on public.lab_sessions for select using (auth.uid() = user_id);
```

- **`progress` (existing, unchanged shape):** grader writes objective results into
  `progress.objectives` JSONB and flips `complete`. Continuity with Tier 1 is exact — same
  table, same column, same `tasks.yaml`-derived keys.
- **Entitlement:** reuse `users` + a subscription flag (the plan keeps
  `users`/`progress`/`subscription` from day one so "paywalling is a flag, not a refactor").
- **Write authority shift:** Tier 1 lets the browser write its own `progress` under RLS. Tier 2
  grading must be **server-authoritative** — the grader writes via the service role so a learner
  can't POST themselves a completion. (See §7.)

## 7. Security boundaries & the grading-integrity limit

**Isolation & network:**

- Sandbox has **no inbound internet**; all browser access is proxied through the control plane.
- **Egress locked down** (prevents the sandbox being used for abuse/mining). Images are
  pre-baked into the sandbox rootfs or pulled from a **private registry mirror** at provision
  time, so labs boot fast and the image supply chain is controlled.
- Control plane ⇄ agent authenticated per session (token/mTLS). Short-lived terminal creds.
- Hard RAM/CPU caps at the VM level; guaranteed teardown via the reconciliation loop even if a
  session record is lost.

**The honest limitation — grading is assistive, not adversarial.** Because the learner has root
over their *own* sandbox, a motivated user can fake command output and "pass" a check. For a
learning product this mostly only hurts the learner, so it's acceptable. Mitigations that raise
the bar without pretending to solve it:

- Run checks from the control-plane side over the management channel (still reads
  user-controlled node state — bounded improvement).
- Server-authoritative `progress` writes prevent the *trivial* cheat (client posting its own
  completion), which is the one that actually matters for paywalls/streaks.

**If certification/credentialing ever needs tamper-proof grading, that is a separate hard
problem and explicitly out of scope here.** Flagged so it isn't assumed solved.

## 8. Cost & economics model

Compute is both the paid feature and the main cost, so the whole product lives or dies on one
number: **effective cost per delivered session-hour.** This section is a *parametric* model —
the rates below are **illustrative placeholders**, not quotes; replace them with real numbers
from whichever provider you pick before making any pricing decision.

### The one formula that matters

```
effective_cost_per_session_hour  =  r / u
```

- **`r`** — provider rate for one sandbox's worth of compute ($/hour). Set by the sandbox size,
  which is driven by the lab: `nodes × runtime.est_ram_mb` from `meta.yaml`.
- **`u`** — utilization: fraction of the time you *pay* for a sandbox that is an actual billable
  user session, vs. idle-in-warm-pool or booting.

Utilization is the entire A-vs-B argument, quantified:

| | Boot latency | Warm buffer needed | Typical `u` | Effective cost multiplier |
|---|---|---|---|---|
| **A. Full VMs** | 30–60s | Large (must mask slow boots) | Low | `r / u` is **high** |
| **B. Firecracker** | ~125ms | Near-zero (boot on demand) | High | `r / u` is **low** |

Same isolation, but Option A pays a big *utilization tax* to hide boot latency. That tax — not
the per-VM rate — is why density matters for margin.

### Cost per session

```
cost_per_session  ≈  r × L / u   +   amortized_pool_idle
```

- **`L`** — average session length (hours), bounded above by `max_duration`, pulled down by
  idle reaping. Idle timeout is the single biggest lever on `L`.
- **`amortized_pool_idle`** — warm-pool VMs kept hot but unassigned, spread across the sessions
  they serve. Large under A, ~0 under B.

### Illustrative scenario (placeholder rates — replace before trusting)

Assume a 2-node FRR lab, ~1.5 GB sandbox, and a **placeholder** rate `r = $0.05/hr`:

| Quantity | Option A (full VM) | Option B (Firecracker) |
|---|---|---|
| Rate `r` (illustrative) | $0.05/hr | $0.05/hr |
| Utilization `u` | ~0.4 | ~0.85 |
| Effective `$/session-hr` = `r/u` | **~$0.125** | **~$0.059** |
| 45-min avg session (`L`=0.75h) | **~$0.094** | **~$0.044** |

→ Under these placeholders, Option A costs roughly **2×** per session — entirely from
utilization, not rate. Plug real quotes in; the *shape* (A ≈ 2–3× B) is the durable takeaway.

### Revenue side & the guardrail that caps your exposure

```
contribution_margin_per_subscriber  =  price  −  (sessions_used × cost_per_session)
absolute_monthly_compute_exposure   =  concurrency_cap × r × 730 hrs
```

- Price a plan's included session-minutes so that a **heavy-but-legitimate** user still clears
  margin — model the p95 user, not the average.
- The **global concurrency cap is your hard budget ceiling**: no matter how viral a launch goes,
  monthly compute can't exceed `concurrency_cap × r × 730`. Set it deliberately; it's the one
  number that makes runaway cost impossible.

### How the §5 levers move the model

| Lever | Effect on cost |
|---|---|
| **Idle timeout** (shorter) | ↓ `L`, ↑ `u` — the biggest single win |
| **Max duration** | Caps worst-case `cost_per_session` |
| **Warm-pool size** | Direct `amortized_pool_idle`; tiny under Firecracker |
| **Concurrency cap** | Hard ceiling on total monthly spend |
| **Sandbox size** (`est_ram_mb`) | Sets `r`; lighter labs are cheaper to host — a *content*-design lever |

**Takeaway:** margin is governed by utilization and session length far more than by the
sticker rate — which is why the isolation mechanism (A vs. B) is an economic decision, and why
the lifecycle guardrails in §5 are cost engineering, not just hygiene.

## 9. Build sequence (when demand justifies it)

1. **`SandboxProvider` interface + `FullVmProvider`** (Option A) against a warm pool — the
   simplest thing that boots a real lab.
2. **In-sandbox agent**: `clab deploy` + ttyd + `exec`. Get one lab reachable in a browser.
3. **Control plane**: session API, state machine, quotas, WS proxy. One-active-lab-per-user +
   global concurrency cap from day one (budget safety).
4. **Grader**: wire existing `tasks.yaml` → `exec` → `progress.objectives`. Reuse, don't rebuild.
5. **Economics hardening**: idle reaping, max-duration, per-plan minutes; observe real cost.
6. **`FirecrackerProvider`** (Option B) once workload shape is known and density matters — no
   changes above the interface.

## 10. Open questions

- **Provider commitment** — rent Firecracker (start on B) vs. run metal (bootstrap on A). Kept
  open per §2; decided at build time.
- **Warm-pool sizing policy** — fixed buffer vs. demand-predictive; cheaper and smaller under
  Option B.
- **Live topology overlay** — worth the extra reads, or is static-from-`clab.yml` enough?
- **Multi-node lab RAM ceilings** — which authored labs are too heavy for the target sandbox
  size, and does that constrain lab design (ties back to `runtime.est_ram_mb`)?
- **Grading integrity ceiling** — revisit only if credentialing becomes a goal (§7).
```
