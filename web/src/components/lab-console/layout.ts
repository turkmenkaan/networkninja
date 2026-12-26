/**
 * Where nodes go on the topology canvas. Pure functions, no React.
 */
import type { Lab } from "../../../../lab-agent/protocol/protocol";

export interface Point {
  x: number;
  y: number;
}

export type Role = "router" | "switch" | "host";

/** Glyph for a node: its graph-icon label, else a guess from image and name. */
export function roleOf(node: { name: string; image: string; icon?: string }): Role {
  if (node.icon) {
    if (/switch|leaf|spine/.test(node.icon)) return "switch";
    if (/host|server|client|pc/.test(node.icon)) return "host";
    return "router";
  }
  if (/(^|\/)frr\b/.test(node.image)) return "router";
  if (/^(sw|switch|leaf|spine)\d*$/.test(node.name)) return "switch";
  if (/^(r|rtr|router|gw|fw|isp)\d*$/.test(node.name)) return "router";
  return "host";
}

/** Positions in arbitrary units: the lab's own if every node has one. */
export function positions(lab: Lab): Map<string, Point> {
  if (lab.nodes.length > 0 && lab.nodes.every((n) => n.position)) {
    return new Map(lab.nodes.map((n) => [n.name, n.position!]));
  }
  return autoLayout(
    lab.nodes.map((n) => n.name),
    lab.links.map((l) => [l.endpoints[0].node, l.endpoints[1].node]),
  );
}

const byName = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/**
 * Lays each connected part out in columns, by distance from one of its two
 * most distant nodes, so chains read left to right. Unlinked parts are stacked.
 */
export function autoLayout(names: string[], links: [string, string][]): Map<string, Point> {
  const nodes = [...names].sort(byName);
  const neighbours = new Map(nodes.map((n) => [n, new Set<string>()]));
  for (const [a, b] of links) {
    if (a === b || !neighbours.has(a) || !neighbours.has(b)) continue;
    neighbours.get(a)!.add(b);
    neighbours.get(b)!.add(a);
  }

  const distancesFrom = (start: string) => {
    const distance = new Map([[start, 0]]);
    for (const node of distance.keys()) {
      for (const next of [...neighbours.get(node)!].sort(byName)) {
        if (!distance.has(next)) distance.set(next, distance.get(node)! + 1);
      }
    }
    return distance;
  };

  const placed = new Map<string, Point>();
  let top = 0;
  for (const node of nodes) {
    if (placed.has(node)) continue;
    const part = [...distancesFrom(node).keys()].sort(byName);
    const reach = (n: string) => Math.max(...distancesFrom(n).values());
    const start = part.reduce((best, n) => (reach(n) > reach(best) ? n : best));
    const points = layOutPart(distancesFrom(start), neighbours);
    const ys = [...points.values()].map((p) => p.y);
    const shift = top - Math.min(...ys);
    for (const [name, p] of points) placed.set(name, { x: p.x, y: p.y + shift });
    top += Math.max(...ys) - Math.min(...ys) + 1;
  }
  return placed;
}

function layOutPart(column: Map<string, number>, neighbours: Map<string, Set<string>>): Map<string, Point> {
  const isLeaf = (n: string) => neighbours.get(n)!.size === 1;
  // An end device behind a device in the middle of a chain would land among
  // the next hops. Put it before its device, or beside it if that column is
  // part of the chain.
  const beside = new Map<string, string>();
  for (const [node, at] of column) {
    const [parent] = neighbours.get(node)!;
    if (!isLeaf(node) || at < 2) continue;
    const onward = [...neighbours.get(parent)!].some((n) => !isLeaf(n) && column.get(n)! >= at);
    if (!onward) continue;
    if (at === 2) column.set(node, 0);
    else beside.set(node, parent);
  }

  const points = new Map<string, Point>();
  const last = Math.max(...column.values());
  for (let x = 0; x <= last; x++) {
    const centre = (n: string) => {
      const ys = [...neighbours.get(n)!].flatMap((m) => (points.has(m) ? [points.get(m)!.y] : []));
      return ys.length ? ys.reduce((a, b) => a + b) / ys.length : 0;
    };
    const members = [...column.keys()]
      .filter((n) => column.get(n) === x && !beside.has(n))
      .sort((a, b) => centre(a) - centre(b) || byName(a, b));
    members.forEach((n, i) => points.set(n, { x, y: i - (members.length - 1) / 2 }));
    let above = -(members.length - 1) / 2;
    let below = (members.length - 1) / 2;
    let down = true;
    for (const [node, parent] of beside) {
      if (column.get(parent) !== x) continue;
      points.set(node, { x, y: down ? ++below : --above });
      down = !down;
    }
  }
  return points;
}

/** A node's box around the centre of its glyph. It grows with the text lines under its name. */
export const NODE = { halfWidth: 60, top: 27, bottom: (lines: number) => 47 + LINE * Math.max(lines, 1) };
export const LINE = 14;
// The smallest gaps leave room for an interface name at both ends of a cable.
const GAP_X = { min: 200, max: 300 };
const GAP_Y = (lines: number) => ({ min: NODE.bottom(lines) + 64, max: NODE.bottom(lines) + 110 });

export interface Fitted {
  points: Map<string, Point>;
  width: number;
  height: number;
}

/**
 * Maps positions to pixels. Glyphs and text keep their size; only distances
 * stretch. The result can be larger than the box, which then scrolls.
 * `lines` is the most text lines any node has under its name.
 */
export function fit(at: Map<string, Point>, box: { width: number; height: number }, lines = 1): Fitted {
  const all = [...at.values()];
  const spanX = spread(all.map((p) => p.x));
  const axis = (
    values: number[],
    closest: number,
    room: number,
    before: number,
    after: number,
    gap: { min: number; max: number },
  ) => {
    const low = Math.min(...values, Infinity);
    const span = spread(values);
    const free = room - before - after;
    const length = span ? Math.min(Math.max(free, (gap.min * span) / closest), (gap.max * span) / closest) : 0;
    const start = before + Math.max(0, (free - length) / 2);
    return {
      size: Math.max(room, before + length + after),
      place: (v: number) => start + (span ? ((v - low) / span) * length : 0),
    };
  };
  // Almost equal values count as one column. Rows only have to keep their
  // distance within a column, not from rows of other columns.
  const sameColumn = (a: Point, b: Point) => Math.abs(a.x - b.x) <= spanX * 0.05;
  const closestX = closestGap(all, (a, b) => (sameColumn(a, b) ? 0 : Math.abs(a.x - b.x)), spanX);
  const closestY = closestGap(all, (a, b) => (sameColumn(a, b) ? Math.abs(a.y - b.y) : 0), spread(all.map((p) => p.y)));
  const x = axis(all.map((p) => p.x), closestX, box.width, NODE.halfWidth + 1, NODE.halfWidth + 1, GAP_X);
  const y = axis(all.map((p) => p.y), closestY, box.height, NODE.top + 1, NODE.bottom(lines) + 1, GAP_Y(lines));
  return {
    points: new Map([...at].map(([name, p]) => [name, { x: x.place(p.x), y: y.place(p.y) }])),
    width: x.size,
    height: y.size,
  };
}

const spread = (values: number[]) => (values.length ? Math.max(...values) - Math.min(...values) : 0);

/** Smallest positive gap between two points, or `otherwise` if there is none. */
function closestGap(points: Point[], gap: (a: Point, b: Point) => number, otherwise: number): number {
  const gaps = points.flatMap((a, i) => points.slice(i + 1).map((b) => gap(a, b))).filter((g) => g > 0);
  return gaps.length ? Math.min(...gaps) : otherwise;
}

export interface Cable {
  /** SVG path between the two glyph centres. */
  path: string;
  /** Where each end's interface name goes. */
  labels: [Point, Point];
}

/**
 * Paths for all links; parallel ones and ones that would cross a node bow.
 * `lines` gives a node's text lines under its name.
 */
export function cables(
  ends: [string, string][],
  points: Map<string, Point>,
  lines: (node: string) => number = () => 1,
): (Cable | null)[] {
  const pairOf = ([a, b]: [string, string]) => [a, b].sort().join("\n");
  const total = new Map<string, number>();
  for (const e of ends) total.set(pairOf(e), (total.get(pairOf(e)) ?? 0) + 1);
  const used = new Map<string, number>();

  return ends.map((end) => {
    const a = points.get(end[0]);
    const b = points.get(end[1]);
    if (!a || !b || end[0] === end[1]) return null;
    const pair = pairOf(end);
    const index = used.get(pair) ?? 0;
    used.set(pair, index + 1);

    const length = Math.hypot(b.x - a.x, b.y - a.y);
    // The normal has the same direction for r1-r2 and r2-r1.
    const sign = end[0] < end[1] ? 1 : -1;
    const normal = { x: (-(b.y - a.y) / length) * sign, y: ((b.x - a.x) / length) * sign };
    let bow = (index - (total.get(pair)! - 1) / 2) * 64;
    // Over the node, not behind the text under it.
    if (bow === 0 && passesNode(end, a, b, points)) bow = normal.y > 0 ? -110 : 110;
    // A quadratic curve reaches half of its control point's distance.
    const control = { x: (a.x + b.x) / 2 + normal.x * bow, y: (a.y + b.y) / 2 + normal.y * bow };
    const at = (t: number): Point => ({
      x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * control.x + t ** 2 * b.x,
      y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * control.y + t ** 2 * b.y,
    });
    return {
      path: `M${a.x} ${a.y}Q${control.x} ${control.y} ${b.x} ${b.y}`,
      labels: [leaveNode(at, a, 1, lines(end[0])), leaveNode(at, b, -1, lines(end[1]))],
    };
  });
}

function passesNode(end: [string, string], a: Point, b: Point, points: Map<string, Point>): boolean {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return [...points].some(([name, p]) => {
    if (end.includes(name)) return false;
    const along = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length;
    const off = Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length;
    return along > 0 && along < length && off < 40;
  });
}

/** Walks along a cable from one end until a label fits outside the node. */
function leaveNode(at: (t: number) => Point, node: Point, direction: 1 | -1, lines: number): Point {
  for (let step = 1; step < 80; step++) {
    const p = at(direction === 1 ? step / 100 : 1 - step / 100);
    const dx = p.x - node.x;
    const dy = p.y - node.y;
    if (Math.abs(dx) > NODE.halfWidth + 18 || dy < -NODE.top - 12 || dy > NODE.bottom(lines) + 11) return p;
  }
  return at(0.5);
}
