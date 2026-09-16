/**
 * /admin/units/[id] - the editor shell.
 *
 * Server side: guard, load the unit, prefer an unsaved draft over the file, and
 * work out what a verify would touch. All the interaction lives in UnitEditor.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { adminPanelEnabled, requireAdmin } from "@/lib/admin/guard";
import { getAdminUnit } from "@/lib/admin/units";
import { planVerify, readDraft, readUnitMdx } from "@/lib/admin/content-writer";
import { UnitEditor } from "@/components/admin/UnitEditor";
import { TypeBadge, VerifiedBadge } from "@/components/ui";

export const metadata: Metadata = {
  title: "Admin editor",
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

  const row = getAdminUnit(params.id);
  if (!row || !row.meta) notFound();

  const draft = readDraft(params.id);
  const fileMdx = readUnitMdx(params.id) ?? "";
  const meta = row.meta;

  const canVerify = row.metaStatus === "published";
  const verifyBlockedReason =
    row.metaStatus === "verified"
      ? "Already verified."
      : canVerify
        ? undefined
        : `Only a published unit can be verified; this one is ${row.metaStatus ?? "unknown"}.`;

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
              Admin · local only
            </span>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-paper">
              {meta.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <TypeBadge type={meta.type} mode={meta.mode} />
              <VerifiedBadge status={meta.status} />
              <span className="font-mono text-xs text-paper-faint">
                meta: {row.metaStatus ?? "none"}
                {row.manifests.length > 0 &&
                  ` · ${row.manifests.map((m) => `${m.pathId}: ${m.status}`).join(" · ")}`}
              </span>
            </div>
          </div>
          <Link
            href={`/units/${row.id}`}
            className="rounded-lg border border-ink-line px-3 py-1.5 font-mono text-xs text-paper-muted transition-colors hover:border-blade/40 hover:text-blade"
          >
            View published page
          </Link>
        </div>
      </div>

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
          verifyPlan={planVerify(row.id, row.metaStatus ?? "unknown")}
          canVerify={canVerify}
          verifyBlockedReason={verifyBlockedReason}
        />
      </div>
    </div>
  );
}
