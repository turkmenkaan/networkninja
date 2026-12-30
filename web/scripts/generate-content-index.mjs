/**
 * Writes the two build artifacts in src/generated/.
 *
 * Runs as the `prebuild` and `predev` npm hooks, so it happens before Next
 * looks at anything.
 *
 *   unit-status.json  publish-status overrides, read from Supabase.
 *   unit-index.json   one entry per built unit, read from ../content.
 *
 * WHY BOTH ARE BAKED AT BUILD TIME:
 *
 *   Status decides what the site lists, links, indexes and locks, and all of
 *   those readers are synchronous (loadPath, flattenPath, pathStats,
 *   sitemap.ts). Fetching per request would mean making them async AND having
 *   ../content available at runtime, which it is not: it sits outside the
 *   traced bundle, so a deployed function cannot read it. Baking keeps the
 *   whole site static and the loaders unchanged.
 *
 *   The admin panel has the mirror-image problem. It runs on the deployed site,
 *   where it cannot read ../content, so it needs unit titles and types handed
 *   to it in the bundle. That is unit-index.json.
 *
 * FAILING OPEN IS THE POINT, AND IT MEANS "NO NEW OVERRIDES", NOT "NO
 * OVERRIDES". If Supabase is unreachable, this LEAVES THE COMMITTED SNAPSHOT
 * ALONE, says so loudly, and exits 0. Clobbering it to `{}` would be far worse
 * than useless: every unit published only in the database would silently revert
 * to its file status, so an outage would unpublish live content. Keeping the
 * last-good snapshot means a build during an outage ships slightly stale
 * statuses, which is recoverable, instead of wrong ones. Only when there is no
 * snapshot at all does it write an empty placeholder.
 *
 * Supabase free-tier projects pause on inactivity, so this is a real scenario
 * rather than a theoretical one, which is also why the read carries a timeout.
 *
 * NOTE: this is plain Node, not TypeScript, because it runs before the build.
 * It re-issues the same `unit_status` select as
 * src/lib/unit-status/store.ts (listStatusOverrides); keep the two in step.
 */
import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { createClient } from "@supabase/supabase-js";

const STATUSES = ["draft", "planned", "published", "verified"];

// npm runs scripts with cwd at the package root (web/), matching the
// CONTENT_DIR default in src/lib/content/paths.ts.
const CONTENT_DIR =
  process.env.CONTENT_DIR ?? path.join(process.cwd(), "..", "content");
const UNITS_DIR = path.join(CONTENT_DIR, "units");
const PATHS_DIR = path.join(CONTENT_DIR, "paths");
const OUT_DIR = path.join(process.cwd(), "src", "generated");

const label = "[generate-content-index]";

function readFileOrNull(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}

function readJsonOrNull(name) {
  const raw = readFileOrNull(path.join(OUT_DIR, name));
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Write only when the bytes actually change, so a no-op build does not churn
 * the file's mtime and invalidate Next's build cache for every page that
 * imports it.
 */
function writeJson(name, value) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, name);
  const next = JSON.stringify(value, null, 2) + "\n";
  if (readFileOrNull(file) === next) return false;
  fs.writeFileSync(file, next, "utf8");
  return true;
}

/* ------------------------------------------------------------------ status */

async function readOverrides() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;

  if (!url || !key) {
    return {
      source: "fallback",
      reason:
        "NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is not set in this environment",
      overrides: {},
    };
  }

  try {
    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      // A paused or slow project must not hang a deploy.
      global: { fetch: (u, o) => fetch(u, { ...o, signal: AbortSignal.timeout(10_000) }) },
    });
    const { data, error } = await supabase
      .from("unit_status")
      .select("unit_id, status");

    if (error) {
      return {
        source: "fallback",
        reason: `query failed: ${error.message}`,
        overrides: {},
      };
    }

    const overrides = {};
    let skipped = 0;
    for (const row of data ?? []) {
      if (typeof row.unit_id === "string" && STATUSES.includes(row.status)) {
        overrides[row.unit_id] = row.status;
      } else {
        skipped += 1;
      }
    }
    if (skipped > 0) {
      console.warn(`${label} ignored ${skipped} row(s) with an unknown status`);
    }
    return { source: "db", reason: null, overrides };
  } catch (err) {
    return {
      source: "fallback",
      reason: `could not reach Supabase: ${err.message}`,
      overrides: {},
    };
  }
}

/* ------------------------------------------------------------------- index */

function readUnitIndex() {
  let entries;
  try {
    entries = fs.readdirSync(UNITS_DIR, { withFileTypes: true });
  } catch {
    return { units: [], paths: [], reason: `could not read ${UNITS_DIR}` };
  }

  // Which manifests list each unit, and with what status. The admin panel shows
  // this so a disagreement between files is visible rather than silent.
  const manifestsByUnit = new Map();
  const paths = [];
  let pathFiles = [];
  try {
    pathFiles = fs.readdirSync(PATHS_DIR).filter((f) => f.endsWith(".yaml"));
  } catch {
    /* no manifests readable; every unit simply reports none */
  }
  for (const file of pathFiles) {
    const raw = readFileOrNull(path.join(PATHS_DIR, file));
    if (raw == null) continue;
    let manifest;
    try {
      manifest = parseYaml(raw);
    } catch (err) {
      console.warn(`${label} skipping unparsable manifest ${file}: ${err.message}`);
      continue;
    }
    const pathId = manifest?.id ?? file.replace(/\.yaml$/, "");
    paths.push({ id: pathId, title: manifest?.title ?? pathId });
    let position = 0;
    for (const mod of manifest?.modules ?? []) {
      for (const u of mod.units ?? []) {
        if (!u?.id) continue;
        if (!manifestsByUnit.has(u.id)) manifestsByUnit.set(u.id, []);
        manifestsByUnit.get(u.id).push({
          pathId,
          // Mirrors loadPath(): a manifest entry with no status is not live.
          status: u.status ?? "planned",
          // Where the unit sits in the path, counted across modules. The admin
          // panel lists units in this order.
          position: position++,
        });
      }
    }
  }

  const units = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const raw = readFileOrNull(path.join(UNITS_DIR, e.name, "meta.yaml"));
    if (raw == null) continue;
    let meta;
    try {
      meta = parseYaml(raw) ?? {};
    } catch (err) {
      console.warn(`${label} skipping unparsable meta ${e.name}: ${err.message}`);
      continue;
    }
    units.push({
      id: meta.id ?? e.name,
      title: meta.title ?? e.name,
      type: meta.type ?? "lesson",
      mode: meta.mode ?? null,
      difficulty: meta.difficulty ?? "beginner",
      estimated_minutes: meta.estimated_minutes ?? 0,
      // Mirrors readUnitMeta(): a meta.yaml with no status is treated as live.
      // Note this is the opposite default from a manifest entry, which is
      // long-standing behaviour rather than something introduced here.
      metaStatus: meta.status ?? "published",
      manifests: manifestsByUnit.get(meta.id ?? e.name) ?? [],
    });
  }
  units.sort((a, b) => a.id.localeCompare(b.id));
  paths.sort((a, b) => a.id.localeCompare(b.id));
  return { units, paths, reason: null };
}

/* -------------------------------------------------------------------- main */

const generatedAt = new Date().toISOString();

const status = await readOverrides();
const existing = readJsonOrNull("unit-status.json");

if (status.source === "db") {
  writeJson("unit-status.json", {
    generatedAt,
    source: "db",
    overrides: status.overrides,
  });
  console.log(
    `${label} ${Object.keys(status.overrides).length} status override(s) from Supabase`,
  );
} else if (existing && existing.overrides) {
  // Keep the committed snapshot. Do NOT clobber it to empty: that would
  // unpublish everything the database had published.
  const kept = Object.keys(existing.overrides).length;
  console.warn(
    `${label} WARNING: could not read unit statuses (${status.reason}).\n` +
      `${label} KEEPING the committed snapshot: ${kept} override(s) from ` +
      `${existing.generatedAt ?? "an earlier build"} (source: ${existing.source}).\n` +
      `${label} Any status changed since then will NOT be in this build.`,
  );
} else {
  // Nothing to fall back to, so start from empty: the site uses file statuses,
  // exactly as it did before this table existed.
  writeJson("unit-status.json", {
    generatedAt,
    source: "placeholder",
    overrides: {},
  });
  console.warn(
    `${label} WARNING: could not read unit statuses (${status.reason}), and\n` +
      `${label} there is no previous snapshot. Building with the statuses in\n` +
      `${label} meta.yaml and the path manifests.`,
  );
}

const index = readUnitIndex();
if (index.units.length > 0) {
  writeJson("unit-index.json", {
    generatedAt,
    paths: index.paths,
    units: index.units,
  });
  console.log(`${label} ${index.units.length} unit(s) indexed from ${UNITS_DIR}`);
} else {
  // Same reasoning: an unreadable content/ must not wipe the index the admin
  // panel depends on.
  console.warn(
    `${label} WARNING: ${index.reason ?? "no units found"}; keeping the existing index.`,
  );
}
