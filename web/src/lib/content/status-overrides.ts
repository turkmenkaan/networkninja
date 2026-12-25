/**
 * The database's say over a unit's publish status, resolved synchronously.
 *
 * WHY A GENERATED FILE. Status decides what the site lists, links, indexes and
 * locks, and every one of those readers is synchronous: loadPath, flattenPath,
 * pathStats, and sitemap.ts are plain functions, and turning them async would
 * cascade through every page. Worse, they read ../content, which is outside the
 * traced bundle and so does not exist at runtime on Vercel, meaning a page
 * re-rendered on demand could not load its own metadata.
 *
 * So the overrides are fetched ONCE, by web/scripts/generate-content-index.mjs
 * before the build, and baked into the JSON imported here. Reading status stays
 * a synchronous object lookup, and a status change takes effect on the next
 * deploy (the admin status route triggers one).
 *
 * FALLBACK BEHAVIOUR. When the generator cannot reach Supabase it writes `{}`
 * rather than failing the build, so the site falls back to the statuses in
 * meta.yaml and the path manifests. An outage can make a recent release appear
 * to revert; it can never take the curriculum offline.
 */
import generated from "@/generated/unit-status.json";
import type { PublishStatus } from "./types";

interface GeneratedStatus {
  generatedAt: string | null;
  /** "db" when the generator reached Supabase, otherwise it fell back. */
  source: string;
  overrides: Record<string, string>;
}

const FILE = generated as GeneratedStatus;
const TABLE = FILE.overrides as Record<string, PublishStatus | undefined>;

/**
 * The status to actually use for a unit: the database's value if it has one,
 * otherwise whatever the file said.
 *
 * Called from both places that read a status out of the filesystem
 * (readUnitMeta for meta.yaml, loadPath for a manifest entry), so a single
 * override governs the unit everywhere at once. That is deliberate: those two
 * sources can disagree with each other on disk, and applying the override to
 * both means anything released through the panel cannot drift.
 */
export function effectiveStatus(
  unitId: string,
  fileStatus: PublishStatus,
): PublishStatus {
  return TABLE[unitId] ?? fileStatus;
}

/** Whether a unit's status is set in the database rather than inherited. */
export function hasStatusOverride(unitId: string): boolean {
  return TABLE[unitId] != null;
}

/** Every override, for the admin panel's "files disagree" reporting. */
export function allStatusOverrides(): Record<string, PublishStatus> {
  const out: Record<string, PublishStatus> = {};
  for (const [id, status] of Object.entries(TABLE)) {
    if (status != null) out[id] = status;
  }
  return out;
}

/**
 * Where this build's statuses came from, so the admin panel can say plainly
 * that the deployed site is running on file statuses rather than on what the
 * database says. Without this a failed lookup at build time would be invisible.
 */
export function statusSource(): {
  source: string;
  generatedAt: string | null;
  trusted: boolean;
} {
  return {
    source: FILE.source,
    generatedAt: FILE.generatedAt,
    trusted: FILE.source === "db",
  };
}
