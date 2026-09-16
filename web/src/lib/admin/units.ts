/**
 * The admin list model: every unit on disk, with BOTH of its status values and
 * the buckets the triage view is organized around.
 *
 * Status lives in two places and they can disagree. The path manifest is
 * authoritative for what the site lists and indexes; the unit's own meta.yaml
 * drives the verified badge (content/README.md:43). A unit whose two values
 * differ is half-broken in a way nothing in the app surfaces today, which is why
 * "mismatch" is its own bucket rather than a footnote.
 *
 * Server-only: reads the content directory.
 */
import { listPathIds, listUnitIds, loadPath, loadUnitMeta } from "@/lib/content/paths";
import { isLive, type PublishStatus, type UnitMeta } from "@/lib/content/types";

export type AdminBucket =
  | "mismatch"
  | "needs-verifying"
  | "verified"
  | "planned"
  | "orphan";

export interface ManifestRef {
  pathId: string;
  pathTitle: string;
  status: PublishStatus;
}

export interface AdminUnitRow {
  id: string;
  meta: UnitMeta | null;
  /** Status recorded in the unit's own meta.yaml. */
  metaStatus: PublishStatus | null;
  /** Every manifest that lists this unit. More than one is normal. */
  manifests: ManifestRef[];
  /** True when any manifest disagrees with meta.yaml. */
  mismatch: boolean;
  bucket: AdminBucket;
}

function bucketFor(
  metaStatus: PublishStatus | null,
  manifests: ManifestRef[],
  mismatch: boolean,
): AdminBucket {
  if (manifests.length === 0) return "orphan";
  if (mismatch) return "mismatch";
  if (metaStatus === "verified") return "verified";
  if (isLive(metaStatus ?? undefined)) return "needs-verifying";
  return "planned";
}

export function listAdminUnits(): AdminUnitRow[] {
  // Index every manifest entry once, rather than re-reading per unit.
  const byUnit = new Map<string, ManifestRef[]>();
  for (const pathId of listPathIds()) {
    const p = loadPath(pathId);
    if (!p) continue;
    for (const mod of p.modules) {
      for (const u of mod.units) {
        const refs = byUnit.get(u.id) ?? [];
        refs.push({ pathId: p.id, pathTitle: p.title, status: u.status });
        byUnit.set(u.id, refs);
      }
    }
  }

  const rows = listUnitIds().map((id) => {
    const meta = loadUnitMeta(id);
    const metaStatus = meta?.status ?? null;
    const manifests = byUnit.get(id) ?? [];
    const mismatch =
      metaStatus != null && manifests.some((m) => m.status !== metaStatus);
    return {
      id,
      meta,
      metaStatus,
      manifests,
      mismatch,
      bucket: bucketFor(metaStatus, manifests, mismatch),
    } satisfies AdminUnitRow;
  });

  return rows.sort((a, b) => a.id.localeCompare(b.id));
}

export function getAdminUnit(id: string): AdminUnitRow | null {
  return listAdminUnits().find((r) => r.id === id) ?? null;
}

/** Counts for the header pills, in the order the triage sections appear. */
export function adminCounts(rows: AdminUnitRow[]) {
  const of = (b: AdminBucket) => rows.filter((r) => r.bucket === b).length;
  return {
    total: rows.length,
    needsVerifying: of("needs-verifying"),
    mismatch: of("mismatch"),
    verified: of("verified"),
    planned: of("planned"),
    orphan: of("orphan"),
  };
}
