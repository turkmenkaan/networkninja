"use client";

/**
 * The Lab Console: a running lab's topology, a terminal for every node the
 * learner clicks, and the lab's objectives. It starts and stops labs too, always
 * on a click: a link to it only chooses the lab. It only talks the agent protocol, so the same component
 * works against the local agent and, later, a hosted one.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Lab, Unit } from "../../../../lab-agent/protocol/protocol";
import type { Objective } from "../../lib/content/types";
import { Logo } from "../Logo";
import { LabConnection, type Phase } from "./connection";
import { FACTS_COMMAND, managementOf, parseFacts, type NodeFacts } from "./facts";
import { OperationNotice, StartLab, StopButton } from "./LabLifecycle";
import { ObjectivesPanel } from "./ObjectivesPanel";
import { TerminalPane } from "./TerminalPane";
import { TopologyCanvas } from "./TopologyCanvas";

interface Tabs {
  open: string[];
  active: string | null;
}

/** What survives a reload of this window. */
interface Saved {
  lab: string | null;
  tabs: Record<string, Tabs>;
}

const STORAGE_KEY = "lab-console";
const NO_TABS: Tabs = { open: [], active: null };

function load(): Saved {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "") as Saved;
    if (saved && typeof saved.tabs === "object") return saved;
  } catch {
    // Nothing saved, or storage is blocked.
  }
  return { lab: null, tabs: {} };
}

/** `unit`: the lab to show first, running or not. */
export function LabConsole({ agentUrl, unit }: { agentUrl: string; unit?: string }) {
  const [connection, setConnection] = useState<LabConnection | null>(null);
  useEffect(() => {
    const c = new LabConnection(agentUrl);
    c.start();
    setConnection(c);
    return () => c.stop();
  }, [agentUrl]);
  return (
    <div className="flex h-dvh flex-col bg-ink font-sans text-paper">
      {connection ? <Console connection={connection} unit={unit} /> : null}
    </div>
  );
}

function Console({ connection, unit: requested }: { connection: LabConnection; unit?: string }) {
  const { phase, labs, operations } = useSyncExternalStore(connection.subscribe, connection.getState, connection.getState);
  const [saved, setSaved] = useState(() => (requested ? { ...load(), lab: requested } : load()));
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // The console works without it.
    }
  }, [saved]);

  // Labs that are gone stay listed while they are shown or have tabs, so that
  // they can be started again and their output stays.
  const names = [
    ...new Set([
      ...(labs ?? []).map((l) => l.name),
      ...Object.keys(saved.tabs).filter((name) => labs && saved.tabs[name].open.length > 0),
      ...(saved.lab ? [saved.lab] : []),
    ]),
  ].sort();
  const current = saved.lab ?? names[0] ?? null;
  const lab = labs?.find((l) => l.name === current);
  const tabs = (current && saved.tabs[current]) || NO_TABS;
  const operation = current ? operations[current] : undefined;
  const operating = Object.values(operations).some((o) => o.state === "running");

  // Keep showing the lab that was chosen by default, also once it stops.
  useEffect(() => {
    if (current) setSaved((s) => (s.lab ? s : { ...s, lab: current }));
  }, [current]);

  const facts = useFacts(connection, phase === "open" ? lab : undefined);
  const situation = `${!!lab} ${operation?.state}`;
  const unit = useFromAgent<Unit>(current && phase === "open" ? connection.unit : null, current, situation);
  const tasks = useFromAgent<Objective[]>(lab && phase === "open" ? connection.objectives : null, current, situation);
  const [showPanel, setShowPanel] = useState(() => matchMedia("(min-width: 768px)").matches);
  const objectives = lab && tasks.value?.length ? tasks.value : null;

  function setTabs(change: (tabs: Tabs) => Tabs) {
    if (!current) return;
    setSaved((s) => ({ lab: current, tabs: { ...s.tabs, [current]: change(s.tabs[current] ?? NO_TABS) } }));
  }
  const show = (node: string) =>
    setTabs((t) => ({ open: t.open.includes(node) ? t.open : [...t.open, node], active: node }));
  const close = (node: string) =>
    setTabs((t) => {
      const open = t.open.filter((n) => n !== node);
      const neighbour = open[Math.min(t.open.indexOf(node), open.length - 1)] ?? null;
      return { open, active: t.active === node ? neighbour : t.active };
    });

  return (
    <>
      <header className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 border-b border-ink-line bg-ink-raised px-4 py-1.5">
        <span className="flex items-center gap-2 font-semibold">
          <Logo className="h-6 w-6 text-blade" />
          Lab Console
        </span>
        {names.length > 1 ? (
          <select
            aria-label="Lab"
            value={current ?? ""}
            onChange={(e) => setSaved((s) => ({ ...s, lab: e.target.value }))}
            className="min-w-0 max-w-full rounded-lg border border-ink-line bg-ink px-2 py-1.5 text-sm hover:border-blade-dim"
          >
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        ) : (
          <h1 className="min-w-0 truncate text-sm text-paper-muted">{current}</h1>
        )}
        {current && lab ? (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {tasks.error ? (
              <span role="alert" className="text-sm text-ember">Objectives are not shown: {tasks.error}</span>
            ) : null}
            {objectives ? (
              <button
                type="button"
                aria-expanded={showPanel}
                onClick={() => setShowPanel((shown) => !shown)}
                className="rounded-lg border border-ink-line px-3 py-1.5 text-sm hover:border-blade-dim hover:bg-ink-glow aria-expanded:bg-ink-glow"
              >
                Objectives
              </button>
            ) : null}
            {unit.value && !unit.value.deployError ? (
              <StopButton key={current} connection={connection} lab={current} disabled={operating || phase !== "open"} />
            ) : null}
          </div>
        ) : null}
      </header>
      <ConnectionNotice phase={phase} />
      {lab ? <OperationNotice key={`${current} operation`} connection={connection} operation={operation} /> : null}
      {labs === null ? (
        <Message title={phase === "connecting" ? "Connecting to the lab agent" : "Waiting for the lab agent"} />
      ) : current === null ? (
        <Message title="No labs are running">
          <p>
            Choose “Open in Lab Console” on a lab&apos;s page, or deploy one from its directory and it appears here by
            itself:
          </p>
          <pre className="mt-3 px-4">sudo containerlab deploy -t topology.clab.yml</pre>
        </Message>
      ) : (
        <div className="relative flex min-h-0 flex-1">
        <Split
          top={
            lab ? (
              <>
                <TopologyCanvas lab={lab} facts={facts} selected={tabs.active} opened={tabs.open} onSelect={show} />
                {lab.linksError ? <LinksNotice lab={lab} /> : null}
              </>
            ) : (
              <StartLab
                key={current}
                connection={connection}
                lab={current}
                unit={unit.value}
                operation={operation}
                hasTabs={tabs.open.length > 0}
              />
            )
          }
          bottom={
            <section aria-label="Terminals" className="flex h-full flex-col bg-ink-inset">
              {tabs.open.length > 0 ? (
                <ul className="flex shrink-0 overflow-x-auto border-b border-ink-line bg-ink-raised">
                  {tabs.open.map((node) => (
                    <Tab
                      key={node}
                      node={node}
                      active={node === tabs.active}
                      onShow={() => show(node)}
                      onClose={() => close(node)}
                    />
                  ))}
                </ul>
              ) : null}
              <div className="relative min-h-0 flex-1">
                {tabs.open.length === 0 && lab ? (
                  <Message title="Click a node to open its terminal">
                    <p>Routers open in vtysh, other nodes in a shell.</p>
                  </Message>
                ) : null}
                {Object.entries(saved.tabs).flatMap(([name, t]) =>
                  t.open.map((node) => (
                    <TerminalPane
                      key={`${name}/${node}`}
                      connection={connection}
                      lab={name}
                      node={node}
                      visible={name === current && node === t.active}
                      nodeRunning={isRunning(labs, name, node)}
                    />
                  )),
                )}
              </div>
            </section>
          }
        />
        {objectives && current ? (
          <aside
            aria-label="Objectives"
            className={`absolute inset-0 z-10 border-l border-ink-line bg-ink-raised md:static md:w-80 md:shrink-0 xl:w-96 ${
              showPanel ? "" : "hidden"
            }`}
          >
            <ObjectivesPanel
              key={current}
              connection={connection}
              lab={current}
              objectives={objectives}
              page={unit.value?.page}
              disabled={
                phase !== "open"
                  ? "The lab agent is not connected."
                  : operation?.state === "running"
                    ? "Checks are available once the lab is ready."
                    : undefined
              }
            />
          </aside>
        ) : null}
        </div>
      )}
    </>
  );
}

/**
 * Asks the agent about a lab, again whenever its `situation` changes. Keeps the
 * last answer for the same lab while the agent is away (`ask` is null).
 */
function useFromAgent<T>(ask: ((lab: string) => Promise<T>) | null, lab: string | null, situation: string) {
  const [answer, setAnswer] = useState<{ lab: string; value: T | null; error?: string } | null>(null);
  useEffect(() => {
    if (!ask || !lab) return;
    let stale = false;
    ask(lab).then(
      (value) => stale || setAnswer({ lab, value }),
      (e: Error) => stale || setAnswer({ lab, value: null, error: e.message }),
    );
    return () => void (stale = true);
  }, [ask, lab, situation]);
  return answer?.lab === lab && answer ? answer : { value: null, error: undefined };
}

const FACTS_INTERVAL = 5000;
const NO_FACTS = {};

/**
 * Keeps the addresses and AS numbers of a lab's running nodes up to date.
 * Nothing announces such changes, so this asks again and again, but only while
 * the page is visible.
 */
function useFacts(connection: LabConnection, lab: Lab | undefined): Record<string, NodeFacts> {
  const [answer, setAnswer] = useState<{ lab: string; json: string; facts: Record<string, NodeFacts> } | null>(null);
  useEffect(() => {
    if (!lab) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout>;
    const running = lab.nodes.filter((n) => n.state === "running");
    async function ask() {
      if (!document.hidden) {
        const found = await Promise.all(
          running.map(async ({ name }) => {
            try {
              const { stdout } = await connection.exec(lab!.name, name, FACTS_COMMAND);
              return [[name, parseFacts(stdout, managementOf(lab!, name))]];
            } catch {
              return []; // it stopped, or the agent is gone; the page says so
            }
          }),
        );
        if (stale) return;
        const facts = Object.fromEntries(found.flat());
        const json = JSON.stringify(facts);
        // The same object while nothing changed, so that nothing is drawn again.
        setAnswer((a) => (a?.lab === lab!.name && a.json === json ? a : { lab: lab!.name, json, facts }));
      }
      timer = setTimeout(() => void ask(), FACTS_INTERVAL);
    }
    void ask();
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [connection, lab]);
  return answer && answer.lab === lab?.name ? answer.facts : NO_FACTS;
}

function isRunning(labs: Lab[], lab: string, node: string): boolean {
  return labs.find((l) => l.name === lab)?.nodes.find((n) => n.name === node)?.state === "running";
}

function Tab({
  node,
  active,
  onShow,
  onClose,
}: {
  node: string;
  active: boolean;
  onShow: () => void;
  onClose: () => void;
}) {
  return (
    <li
      className={`flex shrink-0 items-center border-r border-ink-line ${
        active ? "bg-ink-inset text-paper" : "text-paper-muted hover:bg-ink-glow hover:text-paper"
      }`}
    >
      <button
        type="button"
        onClick={onShow}
        aria-current={active || undefined}
        className="py-2 pl-4 pr-1 text-sm font-medium -outline-offset-2"
      >
        {node}
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label={`Close the ${node} terminal`}
        className="mr-1.5 rounded p-1.5 text-paper-faint hover:bg-ink-line hover:text-paper"
      >
        <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
          <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
    </li>
  );
}

function ConnectionNotice({ phase }: { phase: Phase }) {
  if (phase === "open" || phase === "connecting") return null;
  return (
    <div role="alert" className="border-b border-ink-line bg-sakura-deep px-4 py-2 text-sm text-sakura">
      {phase === "lost"
        ? "Lost the connection to the lab agent. Trying again; your terminals come back when it answers."
        : "The lab agent restarted and needs its new URL. Open the one it printed; this window then reconnects by itself."}
    </div>
  );
}

function LinksNotice({ lab }: { lab: Lab }) {
  return (
    <details className="absolute bottom-2 left-3 max-w-[90%] rounded-lg bg-ink-raised px-3 py-1.5 text-xs text-ember">
      <summary className="cursor-pointer">{lab.links.length ? "Some links are not shown" : "Links are not shown"}</summary>
      <p className="mt-1 max-w-prose text-paper-muted [overflow-wrap:anywhere]">{lab.linksError}</p>
    </details>
  );
}

function Message({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center p-6 text-center text-sm text-paper-muted">
      <h2 className="mb-1 text-base font-semibold text-paper">{title}</h2>
      {children}
    </div>
  );
}

const MIN_SHARE = 15;
const MAX_SHARE = 75;

/** Two panes with a divider that can be dragged or moved with the arrow keys. */
function Split({ top, bottom }: { top: React.ReactNode; bottom: React.ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(42);
  const clamp = (value: number) => Math.min(MAX_SHARE, Math.max(MIN_SHARE, value));

  function drag(event: React.PointerEvent) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { top: start, height } = frame.current!.getBoundingClientRect();
    setShare(clamp(((event.clientY - start) / height) * 100));
  }

  return (
    <div ref={frame} className="flex min-w-0 flex-1 flex-col">
      <section aria-label="Topology" className="relative shrink-0" style={{ height: `${share}%` }}>
        {top}
      </section>
      <div
        role="separator"
        aria-label="Resize the topology"
        aria-orientation="horizontal"
        aria-valuenow={Math.round(share)}
        aria-valuemin={MIN_SHARE}
        aria-valuemax={MAX_SHARE}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={drag}
        onKeyDown={(e) => {
          const step = { ArrowUp: -5, ArrowDown: 5 }[e.key];
          if (!step) return;
          e.preventDefault();
          setShare((s) => clamp(s + step));
        }}
        className="group flex h-2.5 shrink-0 cursor-row-resize touch-none items-center justify-center border-y border-ink-line bg-ink-raised hover:bg-ink-glow"
      >
        <span className="h-0.5 w-10 rounded-full bg-paper-faint group-hover:bg-blade" />
      </div>
      <div className="min-h-0 flex-1">{bottom}</div>
    </div>
  );
}
