import { useEffect, useMemo, useRef, useState } from "react";
import type { Lab, Node as LabNode, NodeState } from "../../../../lab-agent/protocol/protocol";
import { Host, Router, Switch } from "../diagrams/glyphs";
import { cables, fit, positions, roleOf } from "./layout";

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

export function TopologyCanvas({
  lab,
  selected,
  opened,
  onSelect,
}: {
  lab: Lab;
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
    const fitted = fit(at, box);
    const ends = lab.links.map((l): [string, string] => [l.endpoints[0].node, l.endpoints[1].node]);
    return { ...fitted, cables: cables(ends, fitted.points) };
  }, [at, box, lab.links]);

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
  x,
  y,
  selected,
  hasTab,
  onSelect,
}: {
  node: LabNode;
  x: number;
  y: number;
  selected: boolean;
  hasTab: boolean;
  onSelect: () => void;
}) {
  const running = node.state === "running";
  const state = STATES[node.state];
  const Glyph = GLYPHS[roleOf(node)];
  return (
    <button
      type="button"
      onClick={onSelect}
      // A stopped node still leads to the tab with its last output.
      disabled={!running && !hasTab}
      aria-current={selected || undefined}
      title={`${node.kind}, ${node.image}`}
      className={`absolute flex flex-col items-center rounded-xl border px-1 pt-1 transition-colors duration-150 ${
        selected
          ? "border-blade bg-blade-deep"
          : "border-transparent bg-ink enabled:hover:border-blade-dim enabled:hover:bg-ink-glow"
      } disabled:cursor-not-allowed`}
      style={{
        left: x - 48,
        top: y - 27, // puts the glyph's centre on the point the cables meet
        width: 96,
        height: 88,
      }}
    >
      <svg width="88" height="44" viewBox="0 0 88 44" aria-hidden className={`shrink-0 ${running ? "" : "opacity-40 grayscale"}`}>
        <Glyph cx={44} my={22} />
      </svg>
      <span className="max-w-full shrink-0 truncate text-sm font-semibold leading-tight text-paper">{node.name}</span>
      <span className="mt-0.5 flex items-center gap-1.5 text-xs leading-tight text-paper-muted">
        <span className={`h-1.5 w-1.5 rounded-full ${state.dot}`} aria-hidden />
        {state.text}
      </span>
    </button>
  );
}
