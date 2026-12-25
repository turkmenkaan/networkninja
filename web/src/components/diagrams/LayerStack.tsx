/**
 * <LayerStack> - the OSI / TCP-IP stack and frame anatomy, for MDX.
 *
 * Two modes, chosen by which prop you pass:
 *   - `layers`: the classic stack, one row per layer, with optional PDU name,
 *     example protocols, the device that operates there, a TCP/IP mapping
 *     column, and an encapsulation arrow.
 *   - `frame`:  one horizontal bar split into proportional header segments,
 *     for showing what a frame actually carries (and where a tag is inserted).
 *
 * Example (in an .mdx file):
 *   <LayerStack
 *     eyebrow="The OSI model"
 *     arrow="down"
 *     showTcpIp
 *     layers={[
 *       { n: 7, name: "Application", pdu: "Data", examples: ["HTTP", "DNS"] },
 *       { n: 4, name: "Transport", pdu: "Segment", examples: ["TCP", "UDP"], highlight: true },
 *       { n: 1, name: "Physical", pdu: "Bits", device: "Cable" },
 *     ]}
 *     caption="..."
 *   />
 */
import type { ReactNode } from "react";

export interface StackLayer {
  /** Layer number, 7 down to 1. Rendered as the row's badge. */
  n: number;
  name: string;
  /** Protocol data unit at this layer, e.g. "Frame". */
  pdu?: string;
  examples?: string[];
  /** Device that operates at this layer, e.g. "Switch". */
  device?: string;
  highlight?: boolean;
}

export interface FrameField {
  label: string;
  sublabel?: string;
  /** Relative width; defaults to 1. */
  width?: number;
  highlight?: boolean;
  muted?: boolean;
}

export interface LayerStackProps {
  layers?: StackLayer[];
  frame?: FrameField[];
  /** Adds a right-hand column mapping OSI layers to the four-layer model. */
  showTcpIp?: boolean;
  /** "down" = encapsulation, "up" = decapsulation. Omit for no arrow. */
  arrow?: "down" | "up";
  eyebrow?: string;
  caption?: ReactNode;
  ariaLabel?: string;
}

const BLADE = "#4fe0c4";
const SAKURA = "#ff7a8a";
const MUTED = "#9aa3af";
const FAINT = "#5d6675";
const PAPER = "#e6e9ee";
const PANEL = "#11161d";

const W = 720;
const ROW_H = 42;
const ROW_GAP = 6;

/** OSI layer number to its four-layer TCP/IP model equivalent. */
function tcpIpName(n: number): string {
  if (n >= 5) return "Application";
  if (n === 4) return "Transport";
  if (n === 3) return "Internet";
  return "Link";
}

function StackMode({
  layers,
  showTcpIp,
  arrow,
  eyebrow,
  caption,
  ariaLabel,
}: LayerStackProps & { layers: StackLayer[] }) {
  const top = 10;
  const height = top + layers.length * (ROW_H + ROW_GAP) + 6;
  const x0 = arrow ? 46 : 24;
  const x1 = showTcpIp ? W - 132 : W - 24;

  // Group consecutive rows that map to the same TCP/IP layer, so the column
  // draws one bracket per group rather than one per row.
  const groups: { name: string; from: number; to: number }[] = [];
  layers.forEach((l, i) => {
    const name = tcpIpName(l.n);
    const last = groups[groups.length - 1];
    if (last && last.name === name && last.to === i - 1) last.to = i;
    else groups.push({ name, from: i, to: i });
  });

  const label =
    ariaLabel ??
    `Protocol stack: ${layers.map((l) => `layer ${l.n} ${l.name}`).join(", ")}.`;

  return (
    <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} className="block h-auto w-full">
      {arrow ? (
        (() => {
          const yTop = top + 6;
          const yBot = top + layers.length * (ROW_H + ROW_GAP) - ROW_GAP - 6;
          const down = arrow === "down";
          const tipY = down ? yBot : yTop;
          const dir = down ? 1 : -1;
          return (
            <g>
              <line x1={30} y1={down ? yTop : yBot} x2={30} y2={tipY - dir * 8} stroke={FAINT} strokeWidth={1.5} />
              <path d={`M30 ${tipY} L25 ${tipY - dir * 9} L35 ${tipY - dir * 9} Z`} fill={FAINT} />
            </g>
          );
        })()
      ) : null}

      {layers.map((l, i) => {
        const y = top + i * (ROW_H + ROW_GAP);
        const accent = l.highlight ? BLADE : FAINT;
        return (
          <g key={l.n}>
            <rect
              x={x0}
              y={y}
              width={x1 - x0}
              height={ROW_H}
              rx={7}
              fill={PANEL}
              stroke={accent}
              strokeWidth={l.highlight ? 1.6 : 1}
              strokeOpacity={l.highlight ? 1 : 0.7}
            />
            <text x={x0 + 16} y={y + ROW_H / 2 + 4} fontFamily="var(--font-mono)" fontSize={12} fill={l.highlight ? BLADE : MUTED}>
              {l.n}
            </text>
            <text x={x0 + 40} y={y + ROW_H / 2 + 4.5} fontFamily="var(--font-body)" fontSize={13} fontWeight={600} fill={l.highlight ? BLADE : PAPER}>
              {l.name}
            </text>
            {l.pdu ? (
              <text x={x0 + 178} y={y + ROW_H / 2 + 4} fontFamily="var(--font-mono)" fontSize={11} fill={MUTED}>
                {l.pdu}
              </text>
            ) : null}
            {l.examples && l.examples.length ? (
              <text x={x0 + 268} y={y + ROW_H / 2 + 4} fontFamily="var(--font-body)" fontSize={11.5} fill={MUTED}>
                {l.examples.join(", ")}
              </text>
            ) : null}
            {l.device ? (
              <text x={x1 - 14} y={y + ROW_H / 2 + 4} textAnchor="end" fontFamily="var(--font-mono)" fontSize={10} fill={FAINT}>
                {l.device}
              </text>
            ) : null}
          </g>
        );
      })}

      {showTcpIp
        ? groups.map((g) => {
            const yA = top + g.from * (ROW_H + ROW_GAP);
            const yB = top + g.to * (ROW_H + ROW_GAP) + ROW_H;
            const bx = x1 + 18;
            return (
              <g key={`${g.name}-${g.from}`}>
                <path
                  d={`M${bx} ${yA + 2} L${bx + 7} ${yA + 2} L${bx + 7} ${yB - 2} L${bx} ${yB - 2}`}
                  fill="none"
                  stroke={FAINT}
                  strokeWidth={1.2}
                />
                <text x={bx + 15} y={(yA + yB) / 2 + 4} fontFamily="var(--font-body)" fontSize={11.5} fill={MUTED}>
                  {g.name}
                </text>
              </g>
            );
          })
        : null}
    </svg>
  );
}

function FrameMode({ frame, ariaLabel }: LayerStackProps & { frame: FrameField[] }) {
  const x0 = 28;
  const x1 = W - 28;
  const total = frame.reduce((s, f) => s + (f.width ?? 1), 0);
  const barY = 26;
  const barH = 46;
  const height = 118;

  let cursor = x0;
  const segs = frame.map((f) => {
    const w = ((f.width ?? 1) / total) * (x1 - x0);
    const seg = { f, x: cursor, w };
    cursor += w;
    return seg;
  });

  const label = ariaLabel ?? `Frame layout: ${frame.map((f) => f.label).join(", ")}.`;

  return (
    <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} className="block h-auto w-full">
      {segs.map(({ f, x, w }, i) => {
        const color = f.highlight ? BLADE : f.muted ? FAINT : MUTED;
        return (
          <g key={i}>
            <rect
              x={x + 1.5}
              y={barY}
              width={Math.max(w - 3, 2)}
              height={barH}
              rx={5}
              fill={f.highlight ? "rgba(79,224,196,0.10)" : PANEL}
              stroke={color}
              strokeWidth={f.highlight ? 1.6 : 1}
              strokeOpacity={f.muted ? 0.55 : 1}
              strokeDasharray={f.muted ? "5 4" : undefined}
            />
            {w > 54 ? (
              <text
                x={x + w / 2}
                y={barY + (f.sublabel ? 20 : barH / 2 + 4)}
                textAnchor="middle"
                fontFamily="var(--font-mono)"
                fontSize={10.5}
                fontWeight={600}
                fill={f.highlight ? BLADE : PAPER}
              >
                {f.label}
              </text>
            ) : null}
            {/* Mono ~5.1px per char at 10px: skip a sublabel that would spill. */}
            {f.sublabel && w > 74 && f.sublabel.length * 5.1 < w - 12 ? (
              <text x={x + w / 2} y={barY + 36} textAnchor="middle" fontFamily="var(--font-body)" fontSize={10} fill={MUTED}>
                {f.sublabel}
              </text>
            ) : null}
            {w <= 54 ? (
              <text x={x + w / 2} y={barY - 8} textAnchor="middle" fontFamily="var(--font-mono)" fontSize={9.5} fill={color}>
                {f.label}
              </text>
            ) : null}
          </g>
        );
      })}
      <line x1={x0} y1={barY + barH + 16} x2={x1} y2={barY + barH + 16} stroke={FAINT} strokeWidth={1} strokeDasharray="3 6" />
      <text x={x0} y={barY + barH + 32} fontFamily="var(--font-mono)" fontSize={9.5} letterSpacing="0.16em" fill={FAINT}>
        FIRST BIT ON THE WIRE
      </text>
      <text x={x1} y={barY + barH + 32} textAnchor="end" fontFamily="var(--font-mono)" fontSize={9.5} letterSpacing="0.16em" fill={FAINT}>
        LAST
      </text>
    </svg>
  );
}

export function LayerStack(props: LayerStackProps) {
  const { layers, frame, eyebrow, caption } = props;
  if (!layers && !frame) {
    throw new Error("<LayerStack> needs either `layers` or `frame`");
  }
  return (
    <figure className="my-7 rounded-xl border border-ink-line bg-ink-inset px-4 pb-3.5 pt-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.02)]">
      {eyebrow ? (
        <div className="mb-3 font-mono text-[10px] uppercase tracking-[0.22em] text-blade-dim">{eyebrow}</div>
      ) : null}
      {frame ? <FrameMode {...props} frame={frame} /> : <StackMode {...props} layers={layers!} />}
      {caption ? (
        <figcaption className="mt-3 text-center font-sans text-[13px] leading-normal text-paper-muted">{caption}</figcaption>
      ) : null}
    </figure>
  );
}
