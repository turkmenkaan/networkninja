/**
 * Read-only status displays shared by the admin list and unit pages: whether a
 * unit's status is live or waiting for a deploy, and a banner that explains
 * where this page's statuses came from when anything is off.
 *
 * Never color alone: every state is spelled out in words.
 */
import type { AdminState, AdminUnitRow } from "@/lib/admin/units";

export function LiveState({ row }: { row: AdminUnitRow }) {
  if (!row.pending) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-blade/30 px-2.5 py-0.5 font-mono text-[0.7rem] text-blade">
        <span className="h-1.5 w-1.5 rounded-full bg-blade" aria-hidden="true" />
        {row.liveStatus} · live
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-ember/40 px-2.5 py-0.5 font-mono text-[0.7rem] text-ember">
      <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
      {row.liveStatus} now · {row.targetStatus} after deploy
    </span>
  );
}

/** Where a unit's status comes from, in one line. */
export function StatusProvenance({ row }: { row: AdminUnitRow }) {
  const override = row.dbStatus ?? row.bakedStatus;
  return (
    <span className="font-mono text-xs text-paper-faint">
      {override
        ? `set in database: ${row.dbStatus ?? "(unreadable)"} · files: ${row.metaStatus}`
        : `from files: meta ${row.metaStatus}${
            row.manifests.length > 0
              ? ` · ${row.manifests.map((m) => `${m.pathId}: ${m.status}`).join(" · ")}`
              : ""
          }`}
    </span>
  );
}

export function StatusStoreBanner({ state }: { state: AdminState }) {
  const notes: { tone: "warn" | "info"; text: string }[] = [];

  if (state.store.mode === "local-mock") {
    notes.push({
      tone: "info",
      text:
        "Local mock store (ADMIN_LOCAL_MOCK=1): statuses are read from and written to web/.admin-drafts/unit-status.mock.json, not Supabase. Nothing here reaches the build.",
    });
  }
  if (!state.store.ok) {
    notes.push({
      tone: "warn",
      text: `Could not read unit statuses, so status controls are off. ${
        state.store.error ?? ""
      } If the unit_status table is missing, apply supabase/migrations/0006_unit_status.sql (DEPLOY.md).`,
    });
  }
  if (!state.build.trusted) {
    notes.push({
      tone: state.build.source === "fallback" ? "warn" : "info",
      text:
        state.build.source === "placeholder"
          ? "This build has no database statuses baked in (placeholder snapshot), so the site is serving the statuses in content files."
          : `This build could not read the database and kept an earlier snapshot (source: ${state.build.source}${
              state.build.generatedAt ? `, ${state.build.generatedAt}` : ""
            }). Recent changes may be missing until the next successful build.`,
    });
  }

  if (notes.length === 0) return null;
  return (
    <div className="mt-6 space-y-2">
      {notes.map((n, i) => (
        <p
          key={i}
          role={n.tone === "warn" ? "alert" : undefined}
          className={`rounded-lg border px-4 py-2.5 text-sm ${
            n.tone === "warn"
              ? "border-sakura/40 bg-sakura/10 text-paper"
              : "border-ink-line bg-ink-raised/50 text-paper-muted"
          }`}
        >
          {n.text}
        </p>
      ))}
    </div>
  );
}
