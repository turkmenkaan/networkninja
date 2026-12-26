/**
 * <AddressBlock> - IPv4 addressing and subnetting visuals, for MDX.
 *
 * Two modes, chosen by which prop you pass:
 *   - `address` + `prefix`: the anatomy of one address. Draws the 32 bits with
 *     the network/host boundary marked, and an optional table of derived values
 *     (network, first host, last host, broadcast).
 *   - `parent` + `blocks`: a VLSM carve. Each subnet is drawn proportional to
 *     its real size, so a /25 is visibly half the parent and a /26 a quarter.
 *
 * Derived values in `rows` are author-supplied on purpose: this component draws
 * the picture and does not do the subnet arithmetic for you.
 *
 * Example (in an .mdx file):
 *   <AddressBlock
 *     eyebrow="192.168.10.0/26"
 *     address="192.168.10.0" prefix={26} showBinary
 *     rows={[{ label: "Network", value: "192.168.10.0" },
 *            { label: "Broadcast", value: "192.168.10.63" }]}
 *   />
 *   <AddressBlock
 *     parent="10.0.0.0/24"
 *     blocks={[{ cidr: "10.0.0.0/25", label: "Sales", hosts: 126, accent: "blade" },
 *              { cidr: "10.0.0.224/27", label: "unassigned", free: true }]}
 *   />
 */
import type { ReactNode } from "react";

type BlockAccent = "blade" | "sakura" | "muted";

export interface AddressRow {
  label: string;
  value: string;
}

export interface SubnetBlock {
  /** e.g. "10.0.0.128/26". The prefix length sets the drawn width. */
  cidr: string;
  label?: string;
  hosts?: number;
  accent?: BlockAccent;
  /** Unassigned space: drawn dashed and muted. */
  free?: boolean;
}

export interface AddressBlockProps {
  address?: string;
  prefix?: number;
  showBinary?: boolean;
  rows?: AddressRow[];
  parent?: string;
  blocks?: SubnetBlock[];
  eyebrow?: string;
  caption?: ReactNode;
  ariaLabel?: string;
}

const ACCENT: Record<BlockAccent, string> = {
  blade: "#4fe0c4",
  sakura: "#ff7a8a",
  muted: "#9aa3af",
};
const BLADE = ACCENT.blade;
const MUTED = ACCENT.muted;
const FAINT = "#7f8998";
const PAPER = "#e6e9ee";
const PANEL = "#11161d";

const W = 720;

/**
 * Address family and prefix length out of a CIDR string, for IPv4 or IPv6.
 * Throws on a malformed value rather than drawing a misleading bar.
 */
/**
 * Rough rendered width of a label in px. Mono runs about 0.6em per character at
 * these sizes, the body face about 0.52em. Used to drop a label that would
 * overflow its segment and collide with the neighbouring one.
 */
function fits(text: string, fontSize: number, mono: boolean, w: number): boolean {
  return text.length * fontSize * (mono ? 0.6 : 0.52) < w - 10;
}

function parseCidr(cidr: string): { bits: number; prefix: number } {
  const v4 = /^\s*\d{1,3}(?:\.\d{1,3}){3}\s*\/\s*(\d{1,2})\s*$/.exec(cidr);
  if (v4) {
    const p = Number(v4[1]);
    if (p > 32) throw new Error(`<AddressBlock> IPv4 prefix out of range in "${cidr}"`);
    return { bits: 32, prefix: p };
  }
  const v6 = /^\s*[0-9a-fA-F:]+\s*\/\s*(\d{1,3})\s*$/.exec(cidr);
  if (v6) {
    const p = Number(v6[1]);
    if (p > 128) throw new Error(`<AddressBlock> IPv6 prefix out of range in "${cidr}"`);
    return { bits: 128, prefix: p };
  }
  throw new Error(
    `<AddressBlock> could not read a CIDR prefix from "${cidr}". Pass one CIDR per block; put any extra wording in \`label\`.`,
  );
}

function BitsMode({ address, prefix, showBinary, rows, ariaLabel }: AddressBlockProps) {
  const p = prefix ?? 0;
  const octets = address ? address.split(".") : [];
  const cell = 14;
  const gap = 2;
  const octetGap = 12;
  const bitsW = 32 * cell + 28 * gap + 3 * octetGap;
  const x0 = (W - bitsW) / 2;
  const bitsY = 26;
  const rowsY = showBinary ? 104 : 24;
  const height = rowsY + (rows?.length ?? 0) * 22 + 16;

  const xOfBit = (i: number) => x0 + i * (cell + gap) + Math.floor(i / 8) * octetGap;

  const label =
    ariaLabel ??
    `${address ?? "Address"} with a /${p} prefix: ${p} network bits and ${32 - p} host bits.`;

  return (
    <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} className="block h-auto w-full">
      {showBinary ? (
        <g>
          {Array.from({ length: 32 }, (_, i) => {
            const isNet = i < p;
            return (
              <rect
                key={i}
                x={xOfBit(i)}
                y={bitsY}
                width={cell}
                height={20}
                rx={3}
                fill={isNet ? "rgba(79,224,196,0.16)" : PANEL}
                stroke={isNet ? BLADE : FAINT}
                strokeWidth={1}
                strokeOpacity={isNet ? 0.9 : 0.6}
              />
            );
          })}
          {octets.map((o, i) => (
            <text
              key={i}
              x={xOfBit(i * 8) + (8 * cell + 7 * gap) / 2}
              y={bitsY + 36}
              textAnchor="middle"
              fontFamily="var(--font-mono)"
              fontSize={11}
              fill={MUTED}
            >
              {o}
            </text>
          ))}
          {p > 0 && p < 32 ? (
            <g>
              <line
                x1={xOfBit(p) - gap / 2 - 1}
                y1={bitsY - 8}
                x2={xOfBit(p) - gap / 2 - 1}
                y2={bitsY + 26}
                stroke={BLADE}
                strokeWidth={1.5}
              />
              <text
                x={xOfBit(p) - gap / 2 - 1}
                y={bitsY - 12}
                textAnchor="middle"
                fontFamily="var(--font-mono)"
                fontSize={10}
                fill={BLADE}
              >
                /{p}
              </text>
            </g>
          ) : null}
          <text x={x0} y={bitsY + 52} fontFamily="var(--font-mono)" fontSize={9.5} letterSpacing="0.14em" fill={BLADE}>
            {`${p} NETWORK BITS`}
          </text>
          <text
            x={x0 + bitsW}
            y={bitsY + 52}
            textAnchor="end"
            fontFamily="var(--font-mono)"
            fontSize={9.5}
            letterSpacing="0.14em"
            fill={FAINT}
          >
            {`${32 - p} HOST BITS`}
          </text>
        </g>
      ) : null}

      {rows?.map((r, i) => {
        const y = rowsY + i * 22;
        return (
          <g key={r.label}>
            <text x={x0} y={y} fontFamily="var(--font-body)" fontSize={12} fill={MUTED}>
              {r.label}
            </text>
            <text x={x0 + 150} y={y} fontFamily="var(--font-mono)" fontSize={12} fill={PAPER}>
              {r.value}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function CarveMode({ parent, blocks, ariaLabel }: AddressBlockProps & { parent: string; blocks: SubnetBlock[] }) {
  const parentCidr = parseCidr(parent);
  const parentSize = Math.pow(2, parentCidr.bits - parentCidr.prefix);
  const sizes = blocks.map((b) => {
    const c = parseCidr(b.cidr);
    if (c.bits !== parentCidr.bits) {
      throw new Error(
        `<AddressBlock> mixes address families: parent "${parent}" and block "${b.cidr}"`,
      );
    }
    return Math.pow(2, c.bits - c.prefix);
  });
  const drawn = sizes.reduce((s, v) => s + v, 0);
  // If the blocks overflow the parent, scale to what was actually passed so the
  // bar still reads correctly rather than running off the edge.
  const denom = Math.max(parentSize, drawn);

  const x0 = 28;
  const x1 = W - 28;
  const barY = 34;
  const barH = 52;
  const height = 132;

  // Proportional widths are the point for IPv4 (a /25 is visibly half a /24),
  // but a /64 inside a /48 is 1/65536 of the bar and would vanish. When any
  // block would be too narrow to read, fall back to equal widths and say so.
  // A 20px segment is still drawable: it just cannot hold a label, and the
  // prefix-above path covers that. Only fall back when a block would be
  // genuinely invisible, as a /64 is inside a /48.
  const proportional = sizes.map((v) => (v / denom) * (x1 - x0));
  const toScale = Math.min(...proportional) >= 8;
  const widths = toScale ? proportional : blocks.map(() => (x1 - x0) / blocks.length);

  let cursor = x0;
  const segs = blocks.map((b, i) => {
    const seg = { b, x: cursor, w: widths[i] };
    cursor += widths[i];
    return seg;
  });

  const label =
    ariaLabel ?? `${parent} carved into ${blocks.map((b) => b.cidr).join(", ")}.`;

  return (
    <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} className="block h-auto w-full">
      <text x={x0} y={18} fontFamily="var(--font-mono)" fontSize={11} fill={MUTED}>
        {parent}
      </text>
      <text x={x1} y={18} textAnchor="end" fontFamily="var(--font-mono)" fontSize={10} fill={FAINT}>
        {!toScale
          ? "segments not to scale"
          : parentCidr.bits === 32
            ? `${parentSize} addresses`
            : ""}
      </text>
      {segs.map(({ b, x, w }, i) => {
        const color = b.free ? FAINT : ACCENT[b.accent ?? "blade"];
        const cidrFits = fits(b.cidr, 11, true, w);
        return (
          <g key={`${b.cidr}-${i}`}>
            <rect
              x={x + 1.5}
              y={barY}
              width={Math.max(w - 3, 2)}
              height={barH}
              rx={6}
              fill={b.free ? PANEL : "rgba(79,224,196,0.07)"}
              stroke={color}
              strokeWidth={1.2}
              strokeDasharray={b.free ? "5 4" : undefined}
              strokeOpacity={b.free ? 0.7 : 1}
            />
            {cidrFits ? (
              <text x={x + w / 2} y={barY + 21} textAnchor="middle" fontFamily="var(--font-mono)" fontSize={11} fontWeight={600} fill={color}>
                {b.cidr}
              </text>
            ) : null}
            {b.label && fits(b.label, 11, false, w) ? (
              <text x={x + w / 2} y={barY + 37} textAnchor="middle" fontFamily="var(--font-body)" fontSize={11} fill={PAPER}>
                {b.label}
              </text>
            ) : null}
            {b.hosts != null && fits(`${b.hosts} hosts`, 10, false, w) ? (
              <text x={x + w / 2} y={barY + 50} textAnchor="middle" fontFamily="var(--font-body)" fontSize={10} fill={MUTED}>
                {`${b.hosts} hosts`}
              </text>
            ) : null}
            {!cidrFits ? (
              <text x={x + w / 2} y={barY - 8} textAnchor="middle" fontFamily="var(--font-mono)" fontSize={9.5} fill={color}>
                {b.cidr.split("/")[1] ? `/${b.cidr.split("/")[1]}` : b.cidr}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

export function AddressBlock(props: AddressBlockProps) {
  const { parent, blocks, eyebrow, caption } = props;
  if (!parent && !props.address && !props.rows) {
    throw new Error("<AddressBlock> needs either `address` (+ `prefix`) or `parent` + `blocks`");
  }
  if (parent && !blocks?.length) {
    throw new Error("<AddressBlock> got `parent` with no `blocks` to draw");
  }
  return (
    <figure className="my-7 rounded-xl border border-ink-line bg-ink-inset px-4 pb-3.5 pt-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.02)]">
      {eyebrow ? (
        <div className="mb-3 font-mono text-[10px] uppercase tracking-[0.22em] text-blade-dim">{eyebrow}</div>
      ) : null}
      {parent && blocks ? <CarveMode {...props} parent={parent} blocks={blocks} /> : <BitsMode {...props} />}
      {caption ? (
        <figcaption className="mt-3 text-center font-sans text-[13px] leading-normal text-paper-muted">{caption}</figcaption>
      ) : null}
    </figure>
  );
}
