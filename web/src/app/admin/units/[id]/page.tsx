/**
 * /admin/units/[id] - one unit: its status (all three sources), the controls
 * to change it, its status history, and, in local dev only, the MDX editor.
 *
 * Status controls are database writes and work everywhere the panel runs,
 * including production. The editor writes content files, so it only renders
 * where adminContentWritesEnabled() (lib/admin/guard.ts); on the deployed site
 * the page says so instead.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  adminContentWritesEnabled,
  adminPanelEnabled,
  requireAdmin,
} from "@/lib/admin/guard";
import { isSafeUnitId } from "@/lib/admin/ids";
import { loadAdminState } from "@/lib/admin/units";
import { readDraft, readUnitMdx } from "@/lib/admin/content-writer";
import { loadUnitMeta } from "@/lib/content/paths";
import { listUnitEvents, type UnitStatusEvent } from "@/lib/unit-status/store";
import { UnitEditor } from "@/components/admin/UnitEditor";
import { RebuildButton } from "@/components/admin/RebuildButton";
import { StatusControls } from "@/components/admin/StatusControls";
import {
  LiveState,
  StatusProvenance,
  StatusStoreBanner,
} from "@/components/admin/StatusState";
import { TypeBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin unit",
  robots: { index: false, follow: false },
};

export default async function AdminUnitPage({
  params,
}: {
  params: { id: string };
}) {
  if (!adminPanelEnabled()) notFound();
  const admin = await requireAdmin();
  if (!admin) notFound();
  if (!isSafeUnitId(params.id)) notFound();

  const state = await loadAdminState();
  const row = state.rows.find((r) => r.id === params.id);
  if (!row) notFound();

  let events: UnitStatusEvent[] = [];
  let eventsError: string | null = null;
  if (state.store.ok) {
    try {
      events = await listUnitEvents(row.id);
    } catch (e) {
      eventsError = (e as Error).message;
    }
  }

  const contentWrites = adminContentWritesEnabled();
  // content/ only exists locally; on the deployed site this is null and the
  // editor is not rendered.
  const meta = contentWrites ? loadUnitMeta(row.id) : null;
  const draft = meta ? readDraft(row.id) : null;
  const fileMdx = meta ? (readUnitMdx(row.id) ?? "") : "";

  return (
    <div>
      <div className="mx-auto max-w-shell px-5 pt-10 sm:px-8">
        <nav className="mb-5 font-mono text-xs text-paper-faint">
          <Link href="/admin" className="transition-colors hover:text-blade">
            admin
          </Link>
          <span className="px-1.5">/</span>
          <span className="text-blade-dim">{row.id}</span>
        </nav>

        <div className="flex flex-wrap items-start justify-between gap-4 pb-6">
          <div className="min-w-0">
            <span className="font-mono text-xs uppercase tracking-[0.18em] text-blade-dim">
              Admin · {contentWrites ? "local" : "production: status only"}
            </span>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-paper">
              {row.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <TypeBadge type={row.type} mode={row.mode ?? undefined} />
              <LiveState row={row} />
            </div>
            <div className="mt-2">
              <StatusProvenance row={row} />
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Link
              href={`/units/${row.id}`}
              className="rounded-lg border border-ink-line px-3 py-1.5 font-mono text-xs text-paper-muted transition-colors hover:border-blade/40 hover:text-blade"
            >
              View live page
            </Link>
            <RebuildButton
              hookConfigured={state.deployHookConfigured}
              pendingCount={state.rows.filter((r) => r.pending).length}
            />
          </div>
        </div>

        <StatusStoreBanner state={state} />

        <section className="mb-8 mt-6 rounded-xl border border-ink-line bg-ink-raised/40 p-5">
          <h2 className="font-mono text-sm uppercase tracking-[0.14em] text-blade-dim">
            Status
          </h2>
          <p className="mb-4 mt-1 max-w-2xl text-sm text-paper-faint">
            Saved to the database immediately; readers see it after the next
            deploy. The database status overrides meta.yaml and every path
            manifest for this unit.
          </p>
          <StatusControls
            unitId={row.id}
            unitTitle={row.title}
            targetStatus={row.targetStatus}
            storeOk={state.store.ok}
          />
          <History events={events} error={eventsError} />
        </section>
      </div>

      {meta ? (
        <div className="border-t border-ink-line">
          <UnitEditor
            unitId={row.id}
            initialMdx={draft ?? fileMdx}
            initialMeta={{
              title: meta.title,
              summary: meta.summary,
              estimated_minutes: meta.estimated_minutes,
              difficulty: meta.difficulty,
              tags: meta.tags,
            }}
            hasDraft={draft != null && draft !== fileMdx}
          />
        </div>
      ) : (
        <div className="mx-auto max-w-shell px-5 pb-16 sm:px-8">
          <p className="rounded-xl border border-dashed border-ink-line/80 px-4 py-5 font-mono text-xs text-paper-faint">
            {contentWrites
              ? "content.mdx could not be read for this unit."
              : "Editing is local only: content files are not part of the deployed site. Run npm run dev in web/ to edit this unit, then commit and push."}
          </p>
        </div>
      )}
    </div>
  );
}

function History({
  events,
  error,
}: {
  events: UnitStatusEvent[];
  error: string | null;
}) {
  if (error) {
    return <p className="mt-5 text-xs text-sakura">Could not read history: {error}</p>;
  }
  if (events.length === 0) {
    return (
      <p className="mt-5 font-mono text-xs text-paper-faint">
        No status changes recorded in the database yet.
      </p>
    );
  }
  return (
    <div className="mt-5">
      <h3 className="mb-2 font-mono text-[0.68rem] uppercase tracking-[0.12em] text-paper-faint">
        History
      </h3>
      <ol className="space-y-2">
        {events.map((e) => (
          <li key={e.id} className="text-sm text-paper-muted">
            <span className="font-mono text-xs text-paper-faint">
              {new Date(e.createdAt).toISOString().replace("T", " ").slice(0, 16)} UTC
            </span>{" "}
            <span className="text-paper">
              {e.fromStatus ?? "file status"} → {e.toStatus}
            </span>
            {e.verdict && <span className="font-mono text-xs"> · {e.verdict}</span>}
            {e.actorHandle && <span className="text-paper-faint"> · {e.actorHandle}</span>}
            {e.note && <p className="mt-0.5 whitespace-pre-wrap text-xs text-paper-faint">{e.note}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}
