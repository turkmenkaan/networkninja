/**
 * /admin - the triage list.
 *
 * Opens on work outstanding rather than on the whole curriculum: changes saved
 * but not yet deployed, what still needs verifying, and anything whose file
 * statuses disagree. Everything else is collapsed.
 *
 * Admin-only (lib/admin/guard.ts). Runs on the deployed site too, where status
 * controls work (database writes) and MDX editing is off. Reads cookies and the
 * status store per request, so it is dynamic.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  adminContentWritesEnabled,
  adminPanelEnabled,
  requireAdmin,
} from "@/lib/admin/guard";
import {
  adminCounts,
  loadAdminState,
  sortByCurriculum,
  type AdminBucket,
  type AdminUnitRow,
} from "@/lib/admin/units";
import { RebuildButton } from "@/components/admin/RebuildButton";
import { StatusControls } from "@/components/admin/StatusControls";
import { LiveState, StatusStoreBanner } from "@/components/admin/StatusState";
import { ArrowIcon, DifficultyBadge, TypeBadge } from "@/components/ui";
import { CommandPalette } from "@/components/admin/CommandPalette";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

interface SectionSpec {
  bucket: AdminBucket;
  label: string;
  blurb: string;
  open: boolean;
}

/** Fixed order: the work queue first, then the alarm, then finished, then future. */
const SECTIONS: SectionSpec[] = [
  {
    bucket: "pending",
    label: "Awaiting deploy",
    blurb:
      "Status saved in the database, but the running site was built before it. Live after the next deploy.",
    open: true,
  },
  {
    bucket: "needs-verifying",
    label: "Needs verifying",
    blurb: "Published and live, but nobody has run it end to end yet.",
    open: true,
  },
  {
    bucket: "mismatch",
    label: "Status mismatch",
    blurb:
      "No database status, and meta.yaml and the path manifest disagree. The manifest decides listing and indexing; meta.yaml drives the badge. Publishing from here sets one status for both.",
    open: true,
  },
  {
    bucket: "orphan",
    label: "Not listed in any path",
    blurb: "Built on disk but absent from every manifest, so nothing links to it.",
    open: true,
  },
  {
    bucket: "verified",
    label: "Verified",
    blurb: "Run end to end by a human, with the run on record.",
    open: false,
  },
  {
    bucket: "planned",
    label: "Planned and draft",
    blurb: "Announced or in progress, rendered as coming soon.",
    open: false,
  },
];

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: { path?: string; q?: string };
}) {
  if (!adminPanelEnabled()) notFound();
  const admin = await requireAdmin();
  if (!admin) notFound();

  const state = await loadAdminState();
  const all = state.rows;
  const contentWrites = adminContentWritesEnabled();
  const pathFilter = searchParams?.path ?? "";
  const q = (searchParams?.q ?? "").trim().toLowerCase();

  const matching = all.filter((r) => {
    if (pathFilter && !r.manifests.some((m) => m.pathId === pathFilter)) return false;
    if (q && !r.id.includes(q) && !r.title.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });
  const rows = sortByCurriculum(matching, pathFilter || undefined);
  const counts = adminCounts(rows);

  const paths = [...new Map(all.flatMap((r) => r.manifests).map((m) => [m.pathId, m])).values()]
    .sort((a, b) => a.pathId.localeCompare(b.pathId));

  return (
    <div className="mx-auto max-w-shell px-5 pb-16 pt-12 sm:px-8 sm:pt-16">
      <nav className="mb-6 font-mono text-xs text-paper-faint">
        <Link href="/" className="transition-colors hover:text-blade">
          home
        </Link>
        <span className="px-1.5">/</span>
        <span className="text-blade-dim">admin</span>
      </nav>

      <header className="animate-fade-up">
        <span className="font-mono text-xs uppercase tracking-[0.18em] text-blade-dim">
          Admin · {contentWrites ? "local" : "production: status only, editing is local"}
        </span>
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-4">
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-paper sm:text-5xl">
            Curriculum
          </h1>
          <div className="flex items-start gap-3">
            <CommandPalette
              units={all.map((r) => ({
                id: r.id,
                title: r.title,
                status: r.targetStatus,
              }))}
            />
            <RebuildButton
              hookConfigured={state.deployHookConfigured}
              pendingCount={counts.pending}
            />
          </div>
        </div>

        <StatusStoreBanner state={state} />

        <div className="mt-5 flex flex-wrap gap-2 font-mono text-xs text-paper-faint">
          <span className="rounded-full border border-ink-line px-2.5 py-1">
            {counts.total} units
          </span>
          <span
            className={`rounded-full border px-2.5 py-1 ${
              counts.pending > 0 ? "border-ember/40 text-ember" : "border-ink-line"
            }`}
          >
            {counts.pending} awaiting deploy
          </span>
          <span className="rounded-full border border-ink-line px-2.5 py-1">
            {counts.needsVerifying} need verifying
          </span>
          <span
            className={`rounded-full border px-2.5 py-1 ${
              counts.mismatch > 0
                ? "border-sakura/40 text-sakura"
                : "border-ink-line"
            }`}
          >
            {counts.mismatch} mismatch
          </span>
          <span className="rounded-full border border-ink-line px-2.5 py-1">
            {counts.verified} verified
          </span>
          <span className="rounded-full border border-ink-line px-2.5 py-1">
            {counts.planned} planned
          </span>
        </div>

        {/* Filters. A GET form so the view is linkable and needs no client JS. */}
        <form method="get" className="mt-6 flex flex-wrap items-center gap-2">
          <input
            type="search"
            name="q"
            defaultValue={searchParams?.q ?? ""}
            placeholder="Filter by id or title"
            aria-label="Filter by id or title"
            className="w-64 rounded-lg border border-ink-line bg-ink-inset px-3 py-1.5 font-mono text-xs text-paper placeholder:text-paper-faint"
          />
          {pathFilter && <input type="hidden" name="path" value={pathFilter} />}
          <button
            type="submit"
            className="rounded-lg border border-ink-line px-3 py-1.5 font-mono text-xs text-paper-muted transition-colors hover:border-blade/40 hover:text-blade"
          >
            Filter
          </button>
          <span className="mx-1 h-4 w-px bg-ink-line" />
          <FilterChip href="/admin" active={!pathFilter} label="all paths" />
          {paths.map((p) => (
            <FilterChip
              key={p.pathId}
              href={`/admin?path=${p.pathId}`}
              active={pathFilter === p.pathId}
              label={p.pathId}
            />
          ))}
        </form>
      </header>

      <div className="mt-12 space-y-10">
        {SECTIONS.map((spec) => {
          const items = rows.filter((r) => r.bucket === spec.bucket);
          if (items.length === 0) return null;
          return (
            <Section key={spec.bucket} spec={spec} rows={items} storeOk={state.store.ok} />
          );
        })}

        {rows.length === 0 && (
          <div className="rounded-xl border border-dashed border-ink-line/80 bg-ink-raised/30 px-4 py-6 text-center">
            <p className="font-mono text-sm text-paper-muted">No units match.</p>
            <Link
              href="/admin"
              className="mt-2 inline-block font-mono text-xs text-blade transition-colors hover:text-blade-dim"
            >
              Clear filters
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

function FilterChip({
  href,
  active,
  label,
}: {
  href: string;
  active: boolean;
  label: string;
}) {
  return (
    <Link
      href={href}
      className={`rounded-full border px-2.5 py-1 font-mono text-xs transition-colors ${
        active
          ? "border-blade/40 bg-blade/10 text-blade"
          : "border-ink-line text-paper-faint hover:border-blade/40 hover:text-blade"
      }`}
    >
      {label}
    </Link>
  );
}

function Section({
  spec,
  rows,
  storeOk,
}: {
  spec: SectionSpec;
  rows: AdminUnitRow[];
  storeOk: boolean;
}) {
  return (
    <section>
      <details open={spec.open}>
        <summary className="cursor-pointer list-none">
          <div className="mb-1 flex items-baseline gap-3">
            <h2
              className={`font-mono text-sm uppercase tracking-[0.14em] ${
                spec.bucket === "mismatch"
                  ? "text-sakura"
                  : spec.bucket === "pending"
                    ? "text-ember"
                    : "text-blade-dim"
              }`}
            >
              {spec.label}
            </h2>
            <span className="font-mono text-xs text-paper-faint">{rows.length}</span>
          </div>
          <p className="mb-4 max-w-2xl text-sm text-paper-faint">{spec.blurb}</p>
        </summary>
        <ul className="space-y-2">
          {rows.map((row) => (
            <UnitRow key={row.id} row={row} storeOk={storeOk} />
          ))}
        </ul>
      </details>
    </section>
  );
}

function UnitRow({ row, storeOk }: { row: AdminUnitRow; storeOk: boolean }) {
  return (
    <li className="flex items-center gap-3 rounded-xl border border-ink-line bg-ink-raised/50 pr-4 transition-all hover:border-blade/40 hover:bg-ink-glow/60">
      <Link
        href={`/admin/units/${row.id}`}
        className="group flex min-w-0 flex-1 items-center gap-4 py-3.5 pl-4"
      >
        <div className="min-w-0 flex-1">
          <span className="font-display text-base font-semibold text-paper transition-colors group-hover:text-blade">
            {row.title}
          </span>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-paper-faint">
            {row.id}
            <LiveState row={row} />
          </div>
          {row.mismatch && <MismatchNote row={row} />}
          {row.bucket === "orphan" && (
            <div className="mt-1.5 font-mono text-xs text-ember">
              not listed in any path manifest
            </div>
          )}
        </div>
        <div className="hidden shrink-0 items-center gap-2 sm:flex">
          <TypeBadge type={row.type} mode={row.mode ?? undefined} />
          <DifficultyBadge difficulty={row.difficulty} />
        </div>
        <ArrowIcon className="h-4 w-4 shrink-0 text-paper-faint transition-all group-hover:translate-x-0.5 group-hover:text-blade" />
      </Link>
      <StatusControls
        unitId={row.id}
        unitTitle={row.title}
        targetStatus={row.targetStatus}
        storeOk={storeOk}
        compact
      />
    </li>
  );
}

/**
 * Never color alone: the word "mismatch", a glyph, and both values spelled out.
 */
function MismatchNote({ row }: { row: AdminUnitRow }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs">
      <span className="inline-flex items-center gap-1.5 text-sakura">
        <WarningGlyph />
        mismatch
      </span>
      <span className="text-paper-muted">
        meta: {row.metaStatus} is not{" "}
        {row.manifests.map((m) => `${m.pathId}: ${m.status}`).join(", ")}
      </span>
    </div>
  );
}

function WarningGlyph() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3" aria-hidden="true" fill="currentColor">
      <path d="M8 1.5 15 14H1L8 1.5Zm0 4.2a.8.8 0 0 0-.8.86l.25 3.1a.55.55 0 0 0 1.1 0l.25-3.1A.8.8 0 0 0 8 5.7Zm0 5.3a.85.85 0 1 0 0 1.7.85.85 0 0 0 0-1.7Z" />
    </svg>
  );
}
