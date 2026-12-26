/**
 * Decides whether an objective's check passes. The input is what the check's
 * command printed on the node, so this works the same in the Lab Console and
 * in a server-side grader. The format is described in content/README.md.
 */
import type { Objective } from "../content/types";

export interface Verdict {
  passed: boolean;
  /** Why it did not pass, for the learner. Never says what was expected. */
  detail?: string;
}

const OPERATORS = ["equals", "contains", "exists", "greater_than"];

/**
 * Follows the JSONPath subset that tasks.yaml uses: $, .name, ['name'], [0].
 * Returns undefined if nothing is there. Throws if the path itself is wrong.
 */
export function lookup(data: unknown, path: string): unknown {
  const step = /\.([A-Za-z_][\w-]*)|\['([^']*)'\]|\["([^"]*)"\]|\[(\d+)\]/y;
  if (!path.startsWith("$")) throw new Error(`Unsupported path: ${path}`);
  let value = data;
  for (step.lastIndex = 1; step.lastIndex < path.length; ) {
    const at = step.lastIndex;
    const match = step.exec(path);
    if (!match) throw new Error(`Unsupported path: ${path} (at ${at})`);
    const key = match[1] ?? match[2] ?? match[3] ?? match[4];
    value =
      typeof value === "object" && value !== null && Object.hasOwn(value, key)
        ? (value as Record<string, unknown>)[key]
        : undefined;
  }
  return value;
}

/** Throws if the check in tasks.yaml is malformed, which is not the learner's fault. */
export function evaluate(check: NonNullable<Objective["check"]>, stdout: string, stderr = ""): Verdict {
  const { path, ...operators } = check.assert ?? {};
  const names = Object.keys(operators);
  if (check.parse !== "json" || typeof path !== "string" || names.length === 0) {
    throw new Error("This check is incomplete.");
  }
  const unknown = names.find((name) => !OPERATORS.includes(name));
  if (unknown) throw new Error(`Unknown assertion: ${unknown}`);
  lookup(null, path); // a wrong path must not look like a wrong answer

  let data: unknown;
  try {
    data = JSON.parse(stdout);
  } catch {
    const said = (stderr.trim() || stdout.trim()).split("\n")[0];
    return { passed: false, detail: said ? `The node answered: ${shorten(said)}` : "The node gave no answer." };
  }
  const found = lookup(data, path) ?? undefined; // null is nothing, too
  const passed = names.every((name) => holds(name, found, operators[name]));
  if (passed) return { passed };
  return { passed, detail: found === undefined ? "Nothing found yet." : `Found: ${shorten(show(found))}` };
}

function holds(operator: string, found: unknown, wanted: unknown): boolean {
  switch (operator) {
    case "equals":
      return found === wanted;
    case "contains":
      return typeof found === "string" ? found.includes(String(wanted)) : Array.isArray(found) && found.includes(wanted);
    case "exists":
      return (found !== undefined) === wanted;
    default: // greater_than
      return typeof found === "number" && typeof wanted === "number" && found > wanted;
  }
}

const show = (value: unknown) => (typeof value === "string" ? value.trim() || "an empty answer" : JSON.stringify(value));
const shorten = (text: string) => (text.length > 200 ? `${text.slice(0, 200)}…` : text);
