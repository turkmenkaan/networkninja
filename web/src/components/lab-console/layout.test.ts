import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import { NODE, autoLayout, cables, fit, positions, roleOf, type Point } from "./layout.ts";

type Links = [string, string][];
const place = (names: string[], links: Links) =>
  Object.fromEntries([...autoLayout(names, links)].map(([n, p]) => [n, [p.x, p.y]]));

test("a chain reads left to right", () => {
  assert.deepEqual(place(["r1", "r2", "r3"], [["r1", "r2"], ["r2", "r3"]]), { r1: [0, 0], r2: [1, 0], r3: [2, 0] });
});

test("hosts sit on their own switch's side", () => {
  const at = place(
    ["sw1", "sw2", "h1", "h2", "h3", "h4"],
    [["h1", "sw1"], ["h2", "sw1"], ["sw1", "sw2"], ["h3", "sw2"], ["h4", "sw2"]],
  );
  assert.deepEqual([at.h1[0], at.h2[0], at.sw1[0], at.sw2[0], at.h3[0], at.h4[0]], [0, 0, 1, 2, 3, 3]);
});

test("a host in the middle of a chain sits beside its router", () => {
  const at = place(
    ["r1", "r2", "r3", "h1", "h2", "h3"],
    [["h1", "r1"], ["h2", "r2"], ["h3", "r3"], ["r1", "r2"], ["r2", "r3"]],
  );
  assert.equal(at.h2[0], at.r2[0]);
  assert.notEqual(at.h2[1], at.r2[1]);
});

test("odd input: no nodes, no links, self links, unknown ends", () => {
  assert.deepEqual(place([], []), {});
  assert.deepEqual(place(["a", "b"], []), { a: [0, 0], b: [0, 1] });
  assert.deepEqual(place(["a"], [["a", "a"], ["a", "host"]]), { a: [0, 0] });
});

const apart = (points: Point[], dx: number, dy: number) =>
  points.every((a, i) => points.slice(i + 1).every((b) => Math.abs(a.x - b.x) >= dx || Math.abs(a.y - b.y) >= dy));

test("every lab in the library fits without overlapping nodes", () => {
  const units = new URL("../../../../content/units/", import.meta.url);
  let labs = 0;
  for (const unit of readdirSync(units)) {
    const file = new URL(`${unit}/topology.clab.yml`, units);
    if (!existsSync(file)) continue;
    labs++;
    const { topology } = parse(readFileSync(file, "utf8"));
    const names = Object.keys(topology.nodes);
    const links: Links = topology.links.map((l: { endpoints: string[] }) => l.endpoints.map((e) => e.split(":")[0]));
    for (const [box, lines] of [
      [{ width: 1440, height: 350 }, 1],
      [{ width: 1056, height: 350 }, 5],
      [{ width: 390, height: 300 }, 5],
    ] as const) {
      const { points, width, height } = fit(autoLayout(names, links), box, lines);
      const all = [...points.values()];
      assert.equal(all.length, names.length, unit);
      assert.ok(all.every((p) => p.x >= 60 && p.x <= width - 60 && p.y >= 27 && p.y <= height - NODE.bottom(lines)), unit);
      if (box.width === 1440) assert.ok(width === 1440, `${unit} is ${width} wide`);
      assert.ok(apart(all, 121, NODE.bottom(lines) + 28), `${unit}: nodes overlap`);
      const labels = cables(links, points, () => lines).flatMap((c) => c!.labels);
      assert.ok(apart(labels, 28, 11), `${unit}: interface names overlap at ${box.width}`);
      const covered = labels.some((l) => all.some((p) => Math.abs(l.x - p.x) < 74 && l.y > p.y - 33 && l.y < p.y + NODE.bottom(lines) + 5));
      assert.ok(!covered, `${unit}: a node covers an interface name at ${box.width}`);
    }
  }
  assert.ok(labs > 40);
});

test("a lab's own positions win only if every node has one", () => {
  const node = (name: string, position?: Point) => ({ name, kind: "linux", image: "alpine", state: "running" as const, position });
  const lab = { name: "l", links: [], nodes: [node("a", { x: 5, y: 6 }), node("b", { x: 7, y: 8 })] };
  assert.deepEqual(positions(lab).get("b"), { x: 7, y: 8 });
  lab.nodes[1].position = undefined;
  assert.deepEqual(positions(lab).get("b"), { x: 0, y: 1 });
});

test("parallel cables take different paths, in either direction", () => {
  const points = new Map([["a", { x: 0, y: 0 }], ["b", { x: 300, y: 0 }]]);
  const [one, two] = cables([["a", "b"], ["b", "a"]], points);
  assert.notEqual(one!.labels[0].y, two!.labels[1].y);
});

test("a cable bows around a node in its way", () => {
  const points = new Map([["a", { x: 0, y: 0 }], ["b", { x: 200, y: 0 }], ["c", { x: 400, y: 0 }]]);
  assert.match(cables([["a", "c"]], points)[0]!.path, /Q200 -110/);
  assert.match(cables([["a", "b"]], points)[0]!.path, /Q100 0/);
});

test("glyphs: label first, then image, then name", () => {
  const role = (name: string, image: string, icon?: string) => roleOf({ name, image, icon });
  assert.equal(role("h1", "frrouting/frr:v8.4.1"), "router");
  assert.equal(role("r1", "alpine:3.22"), "router");
  assert.equal(role("sw2", "alpine:3.22"), "switch");
  assert.equal(role("srv", "alpine:3.22"), "host");
  assert.equal(role("srv", "alpine:3.22", "switch"), "switch");
});
