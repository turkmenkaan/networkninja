import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import type { Objective } from "../content/types";
import { evaluate, lookup } from "./check.ts";

const check = (assertion: Record<string, unknown>) => ({ parse: "json", assert: assertion });
const passes = (assertion: Record<string, unknown>, value: unknown) =>
  evaluate(check({ path: "$.value", ...assertion }), JSON.stringify({ value })).passed;

test("paths", () => {
  const data = { a: { "10.0.12.2": [{ b: 1 }] }, zero: 0 };
  assert.equal(lookup(data, "$.a['10.0.12.2'][0].b"), 1);
  assert.equal(lookup(data, "$.zero"), 0);
  assert.equal(lookup([{ x: "y" }], "$[0].x"), "y");
  assert.equal(lookup(data, "$.a.none[3].b"), undefined);
  assert.equal(lookup(data, "$.constructor"), undefined);
  assert.equal(lookup(data, "$"), data);
  for (const path of ["a", "$..a", "$.a[*]", "$.a[", "$ .a"]) assert.throws(() => lookup(data, path), /Unsupported/);
});

test("assertions", () => {
  assert.ok(passes({ equals: "Established" }, "Established"));
  assert.ok(!passes({ equals: "1" }, 1));
  assert.ok(passes({ contains: "65002" }, "65002 65001"));
  assert.ok(passes({ contains: "eth1" }, ["lo", "eth1"]));
  assert.ok(!passes({ contains: "eth1" }, 5));
  assert.ok(passes({ greater_than: 0 }, 1));
  assert.ok(!passes({ greater_than: 0 }, 0));
  assert.ok(!passes({ greater_than: 0 }, "7"));
  assert.ok(passes({ exists: true }, []));
  assert.ok(!passes({ exists: true }, null));
  assert.ok(passes({ exists: false }, undefined));
  assert.ok(!passes({ contains: "a", equals: "b" }, "a"));
});

test("a failure says what was found, not what was wanted", () => {
  const wanted = check({ path: "$.value", equals: "secret" });
  assert.deepEqual(evaluate(wanted, '{"value":"Active"}'), { passed: false, detail: "Found: Active" });
  assert.deepEqual(evaluate(wanted, "{}"), { passed: false, detail: "Nothing found yet." });
  assert.deepEqual(evaluate(wanted, "", ""), { passed: false, detail: "The node gave no answer." });
  assert.equal(evaluate(wanted, "", "sh: jq: not found\n").detail, "The node answered: sh: jq: not found");
});

test("a malformed check is an error, not a failure", () => {
  assert.throws(() => evaluate({ parse: "json" }, "{}"));
  assert.throws(() => evaluate(check({ path: "$.a" }), "{}"));
  assert.throws(() => evaluate(check({ path: "$.a", matches: "x" }), "{}"), /matches/);
  assert.throws(() => evaluate(check({ path: "$..a", equals: "x" }), "not json"), /Unsupported/);
});

test("every check in the library can be evaluated", () => {
  const units = new URL("../../../../content/units/", import.meta.url);
  let checks = 0;
  for (const unit of readdirSync(units)) {
    const file = new URL(`${unit}/tasks.yaml`, units);
    if (!existsSync(file)) continue;
    const topology = parse(readFileSync(new URL(`${unit}/topology.clab.yml`, units), "utf8"));
    assert.equal(topology.name, unit, "the Lab Console needs the lab to have its unit's name");
    for (const o of parse(readFileSync(file, "utf8")).objectives as Objective[]) {
      assert.ok(o.id && o.description && o.check?.command, `${unit}/${o.id}`);
      assert.ok(o.check.node! in topology.topology.nodes, `${unit}/${o.id}: no node ${o.check.node}`);
      assert.doesNotThrow(() => evaluate(o.check!, "{}"), `${unit}/${o.id}`);
      checks++;
    }
  }
  assert.ok(checks > 200);
});
