/**
 * The admin list model: every built unit, with all three of the places its
 * status can come from, and the buckets the triage view is organized around.
 *
 * THREE STATUS SOURCES, and the panel shows all of them because they can differ:
 *
 *   file   meta.yaml and each path manifest (read at build time into
 *          src/generated/unit-index.json, because content/ is not in the
 *          deployed bundle). The fallback when the database has nothing to say.
 *   baked  the override this build was made with (src/generated/
 *          unit-status.json). Together with the file value, this is what the
 *          running site is actually serving.
 *   db     the override in public.unit_status right now, read per request.
 *          This is what the NEXT build will serve.
 *
 * A unit is "awaiting deploy" when the next build would serve a different
 * status from this one. That is the honest answer to "is my change live?": a
 * status write is instant, but readers only see it after a rebuild.
 *
 * File-level disagreement (meta.yaml vs a manifest) only matters when there is
 * no override, because an override governs both (lib/content/status-overrides.ts).
 *
 * Server-only: reads the status store.
 */
import unitIndex from "@/generated/unit-index.json";
import { allStatusOverrides, statusSource } from "@/lib/content/status-overrides";
import { isLive, type Difficulty, type LabMode, type PublishStatus, type UnitType } from "@/lib/content/types";
import { listStatusOverrides } from "@/lib/unit-status/store";
import { localMockEnabled } from "@/lib/unit-status/local-mock";
import { deployHookConfigured } from "@/lib/admin/deploy-hook";

export type AdminBucket =
  | "pending"
  | "mismatch"
  | "needs-verifying"
  | "verified"
  | "planned"
  | "orphan";

export interface ManifestRef {
  pathId: string;
  status: PublishStatus;
  /** Where the unit sits in this path, counted across modules. */
  position: number;
}

export interface AdminUnitRow {
  id: string;
  title: string;
  type: UnitType;
  mode: LabMode | null;
  difficulty: Difficulty;
  estimatedMinutes: number;
  /** Status in the unit's own meta.yaml, as of this build. */
  metaStatus: PublishStatus;
  /** Every manifest listing this unit, with its file status, as of this build. */
  manifests: ManifestRef[];
  /** True when there is no override and a manifest disagrees with meta.yaml. */
  mismatch: boolean;
  /** Override in the database right now, or null (none, or unreadable). */
  dbStatus: PublishStatus | null;
  /** Override this build was made with, or null. */
  bakedStatus: PublishStatus | null;
  /** What the running site serves for this unit. */
  liveStatus: PublishStatus;
  /** What the next build will serve. Equal to liveStatus unless pending. */
  targetStatus: PublishStatus;
  /** A status change is saved but not yet deployed. */
  pending: boolean;
  bucket: AdminBucket;
}

export interface AdminState {
  rows: AdminUnitRow[];
  /** Where request-time status came from, and whether it could be read. */
  store: { mode: "supabase" | "local-mock"; ok: boolean; error: string | null };
  /** Where this build's baked statuses came from (db, fallback, placeholder). */
  build: { source: string; generatedAt: string | null; trusted: boolean };
  deployHookConfigured: boolean;
  indexGeneratedAt: string | null;
}

interface IndexUnit {
  id: string;
  title: string;
  type: string;
  mode: string | null;
  difficulty: string;
  estimated_minutes: number;
  metaStatus: string;
  manifests: { pathId: string; status: string; position: number }[];
}

const INDEX = unitIndex as unknown as {
  generatedAt?: string | null;
  units: IndexUnit[];
};

function bucketFor(row: Omit<AdminUnitRow, "bucket">): AdminBucket {
  if (row.pending) return "pending";
  if (row.manifests.length === 0) return "orphan";
  if (row.mismatch) return "mismatch";
  if (row.targetStatus === "verified") return "verified";
  if (isLive(row.targetStatus)) return "needs-verifying";
  return "planned";
}

function buildRows(db: Record<string, PublishStatus> | null): AdminUnitRow[] {
  const baked = allStatusOverrides();
  const rows = INDEX.units.map((u) => {
    const metaStatus = u.metaStatus as PublishStatus;
    const manifests = u.manifests.map((m) => ({
      pathId: m.pathId,
      status: m.status as PublishStatus,
      position: m.position,
    }));
    const bakedStatus = baked[u.id] ?? null;
    const dbStatus = db ? (db[u.id] ?? null) : null;
    const liveStatus = bakedStatus ?? metaStatus;
    // When the store is unreadable, assume nothing changed rather than
    // guessing: the panel says so separately.
    const targetStatus = db ? (dbStatus ?? metaStatus) : liveStatus;
    const override = db ? dbStatus : bakedStatus;
    const mismatch =
      override == null && manifests.some((m) => m.status !== metaStatus);
    const row = {
      id: u.id,
      title: u.title,
      type: u.type as UnitType,
      mode: (u.mode as LabMode | null) ?? null,
      difficulty: u.difficulty as Difficulty,
      estimatedMinutes: u.estimated_minutes,
      metaStatus,
      manifests,
      mismatch,
      dbStatus,
      bakedStatus,
      liveStatus,
      targetStatus,
      pending: targetStatus !== liveStatus,
    };
    return { ...row, bucket: bucketFor(row) } satisfies AdminUnitRow;
  });
  return sortByCurriculum(rows);
}

/**
 * Rows in the order a learner meets them: path by path (alphabetical, like the
 * filter chips), then by position in the path. A unit listed in several paths
 * sorts under the first one, or under `pathId` when the list is filtered to it.
 * Units in no path go last, by id.
 */
export function sortByCurriculum(
  rows: AdminUnitRow[],
  pathId?: string,
): AdminUnitRow[] {
  const place = (r: AdminUnitRow) =>
    r.manifests.find((m) => m.pathId === pathId) ??
    [...r.manifests].sort((a, b) => a.pathId.localeCompare(b.pathId))[0];
  return [...rows].sort((a, b) => {
    const x = place(a);
    const y = place(b);
    if (!x || !y) return x ? -1 : y ? 1 : a.id.localeCompare(b.id);
    return x.pathId.localeCompare(y.pathId) || x.position - y.position;
  });
}

/** Everything the list and unit pages need, in one read of the store. */
export async function loadAdminState(): Promise<AdminState> {
  const mode = localMockEnabled() ? "local-mock" : "supabase";
  let db: Record<string, PublishStatus> | null = null;
  let error: string | null = null;
  try {
    db = await listStatusOverrides();
  } catch (e) {
    // Most likely migration 0006 has not been applied to this project yet.
    error = (e as Error).message;
  }
  return {
    rows: buildRows(db),
    store: { mode, ok: db != null, error },
    build: statusSource(),
    deployHookConfigured: deployHookConfigured(),
    indexGeneratedAt: INDEX.generatedAt ?? null,
  };
}

/** True when the unit exists in this build's index. */
export function isKnownUnit(id: string): boolean {
  return INDEX.units.some((u) => u.id === id);
}

/** The file status of a unit as of this build, or null if unknown. */
export function fileStatusOf(id: string): PublishStatus | null {
  const u = INDEX.units.find((x) => x.id === id);
  return u ? (u.metaStatus as PublishStatus) : null;
}

/** Counts for the header pills, in the order the triage sections appear. */
export function adminCounts(rows: AdminUnitRow[]) {
  const of = (b: AdminBucket) => rows.filter((r) => r.bucket === b).length;
  return {
    total: rows.length,
    pending: of("pending"),
    needsVerifying: of("needs-verifying"),
    mismatch: of("mismatch"),
    verified: of("verified"),
    planned: of("planned"),
    orphan: of("orphan"),
  };
}
