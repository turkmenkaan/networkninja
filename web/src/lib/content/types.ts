/**
 * Typed shapes for the NetworkNinjas content library.
 *
 * The source of truth is the files under ../content (paths/, units/). These
 * types mirror the YAML/MDX schema documented in docs/PLAN.md and
 * content/README.md. Nothing here is duplicated content — these are just the
 * shapes the loaders produce.
 */

export type UnitType = "lesson" | "lab";
export type LabMode = "guided" | "challenge" | "broken";
export type Difficulty = "beginner" | "intermediate" | "advanced";
/**
 * A unit's publish status. The progression is:
 *
 *   draft     -> being written, not listed anywhere.
 *   planned   -> announced but unbuilt; rendered as "coming soon".
 *   published -> written and live, but nobody has run it end to end on real
 *                infrastructure.
 *   verified  -> a human personally ran it (for a lab, a real
 *                `containerlab deploy` on Linux where every tasks.yaml
 *                assertion was observed against real output) and it passed.
 *
 * `verified` is strictly stronger than `published`: anything verified is also
 * live. Gate on isLive() below, never on an exact comparison to "published".
 */
export type PublishStatus = "draft" | "planned" | "published" | "verified";

/**
 * The single gate for "is this unit listed, linked and indexed?".
 *
 * Every call site that decides whether a unit appears on a path page, counts
 * toward a path's stats, or enters the sitemap MUST use this rather than
 * comparing to "published" directly. Adding a fifth status that is also live is
 * then one edit here instead of a hunt across the app.
 *
 * Lives in this (dependency-free) module on purpose: `paths.ts` imports
 * `node:fs`, and the badge components in components/ui.tsx are pulled into
 * client bundles, so the helper has to be importable from both.
 */
export function isLive(status: PublishStatus | string | undefined): boolean {
  return status === "published" || status === "verified";
}

/** runtime block — ignored in Tier 1, consumed by the Tier 2 runner. */
export interface UnitRuntime {
  nodes?: number;
  est_ram_mb?: number;
  images?: string[];
  est_boot_seconds?: number;
}

/** Parsed meta.yaml for a unit. */
export interface UnitMeta {
  id: string;
  type: UnitType;
  title: string;
  summary: string;
  path?: string;
  module?: string;
  difficulty: Difficulty;
  estimated_minutes: number;
  prerequisites: string[];
  tags: string[];
  mode?: LabMode; // labs only
  runtime?: UnitRuntime;
  status: PublishStatus;
  version: number;
}

/** A single objective from tasks.yaml. */
export interface Objective {
  id: string;
  description: string;
  /**
   * The human-facing command the learner actually runs (a full
   * `docker exec ... vtysh -c '...'`, non-JSON). Shown in the Tier-1 checklist.
   * The `check` below stays JSON + assert for the Tier-2 auto-grader.
   */
  display_command?: string;
  hint?: string;
  check?: {
    node?: string;
    command?: string;
    parse?: string;
    assert?: Record<string, unknown>;
  };
}

/** A fully-loaded unit: metadata + rendered content + (for labs) lab extras. */
export interface Unit {
  meta: UnitMeta;
  /** Raw MDX source of content.mdx (compiled at render time). */
  contentSource: string;
  /** Lab-only extras. */
  lab?: {
    objectives: Objective[];
    /** Raw topology.clab.yml, served for the "download topology" affordance. */
    topologyYaml: string | null;
    topologyFilename: string;
    /** Raw solution.mdx source, revealed on demand. */
    solutionSource: string | null;
  };
}

/** A unit as it appears inside a path manifest (id + per-path status). */
export interface PathUnitRef {
  id: string;
  /**
   * Status from the manifest, which is authoritative for what gets listed and
   * indexed. Drives lock state via isLive(): published and verified are live,
   * draft and planned are locked.
   */
  status: PublishStatus;
  /** Resolved metadata if the unit is built; null for not-yet-authored ids. */
  meta: UnitMeta | null;
}

export interface PathModule {
  id: string;
  title: string;
  units: PathUnitRef[];
}

export interface LearningPath {
  id: string;
  title: string;
  summary: string;
  network_os?: string;
  status: string;
  modules: PathModule[];
}

/** Flattened, ordered list of live units across a path, driving prev/next. */
export interface PathFlatUnit {
  id: string;
  moduleId: string;
  moduleTitle: string;
  meta: UnitMeta;
}
