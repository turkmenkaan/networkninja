"use client";

/**
 * The Lab Console: a running lab's topology, and a terminal for every node the
 * learner clicks. It only talks the agent protocol, so the same component
 * works against the local agent and, later, a hosted one.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Lab } from "../../../../lab-agent/protocol/protocol";
import { Logo } from "../Logo";
import { LabConnection, type Phase } from "./connection";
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

export function LabConsole({ agentUrl }: { agentUrl: string }) {
  const [connection, setConnection] = useState<LabConnection | null>(null);
  useEffect(() => {
    const c = new LabConnection(agentUrl);
    c.start();
    setConnection(c);
    return () => c.stop();
  }, [agentUrl]);
  return (
    <div className="flex h-dvh flex-col bg-ink font-sans text-paper">
      {connection ? <Console connection={connection} /> : null}
    </div>
  );
}

function Console({ connection }: { connection: LabConnection }) {
  const { phase, labs } = useSyncExternalStore(connection.subscribe, connection.getState, connection.getState);
  const [saved, setSaved] = useState(load);
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // The console works without it.
    }
  }, [saved]);

  // Labs that are gone but have tabs stay listed, so their output stays too.
  const names = [
    ...new Set([
      ...(labs ?? []).map((l) => l.name),
      ...Object.keys(saved.tabs).filter((name) => labs && saved.tabs[name].open.length > 0),
    ]),
  ];
  const current = saved.lab && names.includes(saved.lab) ? saved.lab : names[0] ?? null;
  const lab = labs?.find((l) => l.name === current);
  const tabs = (current && saved.tabs[current]) || NO_TABS;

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
      </header>
      <ConnectionNotice phase={phase} />
      {labs === null ? (
        <Message title={phase === "connecting" ? "Connecting to the lab agent" : "Waiting for the lab agent"} />
      ) : current === null ? (
        <Message title="No labs are running">
          <p>Deploy one from its directory and it appears here by itself:</p>
          <pre className="mt-3 px-4">sudo containerlab deploy -t topology.clab.yml</pre>
        </Message>
      ) : (
        <Split
          top={
            lab ? (
              <>
                <TopologyCanvas lab={lab} selected={tabs.active} opened={tabs.open} onSelect={show} />
                {lab.linksError ? <LinksNotice lab={lab} /> : null}
              </>
            ) : (
              <Message title={`${current} is not running`}>
                <p>Its terminals keep their last output until you close them.</p>
              </Message>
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
                {tabs.open.length === 0 ? (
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
      )}
    </>
  );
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
    <div ref={frame} className="flex min-h-0 flex-1 flex-col">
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
