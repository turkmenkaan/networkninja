import { useEffect, useMemo, useRef, useState } from "react";
import type { Lab, Node as LabNode, NodeState } from "../../../../lab-agent/protocol/protocol";
import { Host, Router, Switch } from "../diagrams/glyphs";
import { addressLines, type NodeFacts } from "./facts";
import { LINE, NODE, cables, fit, positions, roleOf } from "./layout";

const GLYPHS = { router: Router, switch: Switch, host: Host };

const STATES: Record<NodeState, { text: string; dot: string }> = {
  running: { text: "running", dot: "bg-blade" },
  created: { text: "starting", dot: "bg-ember animate-pulse-dot" },
  restarting: { text: "restarting", dot: "bg-ember animate-pulse-dot" },
  paused: { text: "paused", dot: "bg-ember" },
  removing: { text: "stopping", dot: "bg-paper-faint" },
  exited: { text: "stopped", dot: "bg-paper-faint" },
  dead: { text: "stopped", dot: "bg-paper-faint" },
};

/** The text under a node's name. "running" goes without saying: the dot shows it. */
function linesOf(node: LabNode, facts?: NodeFacts): { as: string[]; addresses: string[]; state: string[] } {
  if (node.state !== "running") return { as: [], addresses: [], state: [STATES[node.state].text] };
  return { as: facts?.asn ? [`AS ${facts.asn}`] : [], addresses: facts ? addressLines(facts) : [], state: [] };
}

export function TopologyCanvas({
  lab,
  facts,
  selected,
  opened,
  onSelect,
}: {
  lab: Lab;
  facts: Record<string, NodeFacts>;
  selected: string | null;
  /** Nodes that have a terminal tab. */
  opened: string[];
  onSelect: (node: string) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setBox({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  const at = useMemo(() => positions(lab), [lab]);
  const view = useMemo(() => {
    if (!box) return null;
    const count = new Map(
      lab.nodes.map((n) => [n.name, Object.values(linesOf(n, facts[n.name])).flat().length]),
    );
    const fitted = fit(at, box, Math.max(1, ...count.values()));
    const ends = lab.links.map((l): [string, string] => [l.endpoints[0].node, l.endpoints[1].node]);
    return { ...fitted, cables: cables(ends, fitted.points, (name) => count.get(name) ?? 1) };
  }, [at, box, lab, facts]);

  return (
    <div ref={frame} className="absolute inset-0 overflow-auto">
      {view ? (
        <div className="relative" style={{ width: view.width, height: view.height }}>
          <svg width={view.width} height={view.height} className="absolute inset-0" aria-hidden>
            {lab.links.map((l, i) => {
              const cable = view.cables[i];
              if (!cable) return null;
              const active = l.endpoints.some((e) => e.node === selected);
              return (
                <g key={i}>
                  <path
                    d={cable.path}
                    className={`fill-none transition-colors duration-200 ${active ? "stroke-blade" : "stroke-blade-dim"}`}
                    strokeWidth={active ? 2.5 : 2}
                  />
                  {cable.labels.map((p, end) => (
                    <text
                      key={end}
                      x={p.x}
                      y={p.y + 3.5}
                      textAnchor="middle"
                      strokeWidth={6}
                      className="fill-paper-muted stroke-ink font-mono text-[11px]"
                      style={{ paintOrder: "stroke" }}
                    >
                      {l.endpoints[end].interface}
                    </text>
                  ))}
                </g>
              );
            })}
          </svg>
          {lab.nodes.map((node) => {
            const p = view.points.get(node.name)!;
            return (
              <NodeButton
                key={node.name}
                node={node}
                facts={facts[node.name]}
                x={p.x}
                y={p.y}
                selected={node.name === selected}
                hasTab={opened.includes(node.name)}
                onSelect={() => onSelect(node.name)}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function NodeButton({
  node,
  facts,
  x,
  y,
  selected,
  hasTab,
  onSelect,
}: {
  node: LabNode;
  facts?: NodeFacts;
  x: number;
  y: number;
  selected: boolean;
  hasTab: boolean;
  onSelect: () => void;
}) {
  const running = node.state === "running";
  const state = STATES[node.state];
  const lines = linesOf(node, facts);
  const addresses = running ? (facts?.addresses ?? []).map((a) => `\n${a.interface}: ${a.address}`).join("") : "";
  const Glyph = GLYPHS[roleOf(node)];
  return (
    <button
      type="button"
      onClick={onSelect}
      // A stopped node still leads to the tab with its last output.
      disabled={!running && !hasTab}
      aria-current={selected || undefined}
      title={`${node.kind}, ${node.image}${addresses}`}
      className={`absolute flex flex-col items-center rounded-xl border pt-1 transition-colors duration-150 ${
        selected
          ? "border-blade bg-blade-deep"
          : "border-transparent bg-ink enabled:hover:border-blade-dim enabled:hover:bg-ink-glow"
      } disabled:cursor-not-allowed`}
      style={{
        left: x - NODE.halfWidth,
        top: y - NODE.top, // puts the glyph's centre on the point the cables meet
        width: 2 * NODE.halfWidth,
        height: NODE.top + NODE.bottom(Object.values(lines).flat().length),
      }}
    >
      <svg width="88" height="44" viewBox="0 0 88 44" aria-hidden className={`shrink-0 ${running ? "" : "opacity-40 grayscale"}`}>
        <Glyph cx={44} my={22} />
      </svg>
      <span className="flex max-w-full shrink-0 items-center gap-1.5 px-1 text-sm font-semibold leading-tight text-paper">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${state.dot}`} aria-hidden />
        <span className="truncate">{node.name}</span>
        {running ? <span className="sr-only">running</span> : null}
      </span>
      {[...lines.state, ...lines.as].map((text) => (
        <span key={text} className="text-xs text-paper-muted" style={{ lineHeight: `${LINE}px` }}>
          {text}
        </span>
      ))}
      {lines.addresses.map((text) => (
        <span
          key={text}
          className="max-w-full shrink-0 truncate font-mono text-[11px] text-paper-muted"
          style={{ lineHeight: `${LINE}px` }}
        >
          {text}
        </span>
      ))}
    </button>
  );
}
