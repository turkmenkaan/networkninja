/**
 * Device glyphs shared by <ASTopology> and the Lab Console. Each draws itself
 * around the centre (`cx`, `my`) of the surrounding SVG.
 */
export const SWITCH_W = 78;
export const SWITCH_H = 26;
export const HOST_W = 46;
export const HOST_H = 34;

/** The router glyph: a small cylinder with two opposing routing arrows. */
export function Router({ cx, my, muted }: { cx: number; my: number; muted?: boolean }) {
  const stroke = muted ? "#2a3340" : "#2f5b53";
  const rx = 25;
  const ry = 6.5;
  return (
    <g>
      <ellipse cx={cx} cy={my + 9} rx={rx} ry={ry} fill="#10141b" stroke={stroke} strokeWidth={1.4} />
      <rect x={cx - rx} y={my - 9} width={rx * 2} height={18} fill="#10141b" />
      <line x1={cx - rx} y1={my - 9} x2={cx - rx} y2={my + 9} stroke={stroke} strokeWidth={1.4} />
      <line x1={cx + rx} y1={my - 9} x2={cx + rx} y2={my + 9} stroke={stroke} strokeWidth={1.4} />
      <ellipse cx={cx} cy={my - 9} rx={rx} ry={ry} fill="#161c26" stroke={stroke} strokeWidth={1.4} />
      {/* routing arrows (->/<-) on the lid */}
      <line x1={cx - 8} y1={my - 12} x2={cx + 5} y2={my - 12} stroke="#4fe0c4" strokeWidth={1.5} />
      <path d={`M${cx + 5} ${my - 15} L${cx + 10} ${my - 12} L${cx + 5} ${my - 9} Z`} fill="#4fe0c4" />
      <line x1={cx + 8} y1={my - 6} x2={cx - 5} y2={my - 6} stroke="#4fe0c4" strokeWidth={1.5} />
      <path d={`M${cx - 5} ${my - 9} L${cx - 10} ${my - 6} L${cx - 5} ${my - 3} Z`} fill="#4fe0c4" />
    </g>
  );
}

/** A flat switch chassis with port ticks along the bottom edge. */
export function Switch({ cx, my, muted }: { cx: number; my: number; muted?: boolean }) {
  const stroke = muted ? "#2a3340" : "#2f5b53";
  const accent = muted ? "#2fa890" : "#4fe0c4";
  const x = cx - SWITCH_W / 2;
  const y = my - SWITCH_H / 2;
  return (
    <g>
      <rect x={x} y={y} width={SWITCH_W} height={SWITCH_H} rx={4} fill="#161c26" stroke={stroke} strokeWidth={1.4} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect
          key={i}
          x={x + 8 + i * 11}
          y={y + SWITCH_H - 8}
          width={7}
          height={4}
          rx={1}
          fill={accent}
          fillOpacity={0.75}
        />
      ))}
      <line x1={x + 8} y1={y + 8} x2={x + SWITCH_W - 8} y2={y + 8} stroke={accent} strokeWidth={1.3} strokeOpacity={0.5} />
    </g>
  );
}

/** A small screen glyph for an end device. */
export function Host({ cx, my, muted }: { cx: number; my: number; muted?: boolean }) {
  const stroke = muted ? "#2a3340" : "#2f5b53";
  const accent = muted ? "#2fa890" : "#4fe0c4";
  const x = cx - HOST_W / 2;
  const y = my - HOST_H / 2;
  return (
    <g>
      <rect x={x} y={y} width={HOST_W} height={HOST_H - 8} rx={3.5} fill="#10141b" stroke={stroke} strokeWidth={1.4} />
      <line x1={x + 7} y1={y + 8} x2={x + HOST_W - 7} y2={y + 8} stroke={accent} strokeWidth={1.2} strokeOpacity={0.55} />
      <line x1={x + 7} y1={y + 13} x2={x + HOST_W - 14} y2={y + 13} stroke={accent} strokeWidth={1.2} strokeOpacity={0.35} />
      <line x1={cx} y1={y + HOST_H - 8} x2={cx} y2={y + HOST_H - 3} stroke={stroke} strokeWidth={1.4} />
      <line x1={cx - 9} y1={y + HOST_H - 3} x2={cx + 9} y2={y + HOST_H - 3} stroke={stroke} strokeWidth={1.4} />
    </g>
  );
}
