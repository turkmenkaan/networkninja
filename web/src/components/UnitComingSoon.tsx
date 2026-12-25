/**
 * What a unit page renders when the unit is not live (draft or planned).
 *
 * The site has always had a "coming soon" treatment for locked rows on a path
 * page, but the unit page itself never checked status, so a planned unit's full
 * content was prerendered and publicly reachable by URL. This is the other half
 * of that gate: the unit is acknowledged, its shape is described, and none of
 * its teaching content is rendered.
 *
 * Deliberately not a 404. These pages are real and will be filled in; saying so
 * is more useful to a reader who followed a link or a bookmark than pretending
 * the unit does not exist. The page carries `noindex` (set in the route's
 * generateMetadata) so it stays out of search results until it is released.
 */
import Link from "next/link";
import type { UnitMeta } from "@/lib/content/types";
import {
  Pill,
  TypeBadge,
  DifficultyBadge,
  MinutesBadge,
  LockIcon,
  ArrowIcon,
} from "@/components/ui";

export function UnitComingSoon({ meta }: { meta: UnitMeta }) {
  // lab-environment-setup is shared across paths and so declares no single one;
  // everything else names its path in meta.yaml.
  const backHref = meta.path ? `/paths/${meta.path}` : "/paths";
  const backLabel = meta.path ? "Back to the path" : "Browse the paths";

  return (
    <div className="mx-auto max-w-prose px-5 py-16 sm:px-8 sm:py-24">
      <p className="font-mono text-xs uppercase tracking-[0.18em] text-ember">
        Not published yet
      </p>

      <h1 className="mt-4 font-display text-4xl font-extrabold leading-tight tracking-tight text-paper">
        {meta.title}
      </h1>

      {meta.summary && (
        <p className="mt-4 text-lg leading-relaxed text-paper-muted">
          {meta.summary}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2.5">
        <TypeBadge type={meta.type} mode={meta.mode} />
        <DifficultyBadge difficulty={meta.difficulty} />
        {meta.estimated_minutes > 0 && (
          <MinutesBadge minutes={meta.estimated_minutes} />
        )}
        <Pill tone="ember">
          <LockIcon className="h-3 w-3" />
          coming soon
        </Pill>
      </div>

      <div className="mt-10 rounded-xl border border-dashed border-ink-line/80 bg-ink-raised/30 px-5 py-5">
        <p className="text-sm leading-relaxed text-paper-muted">
          This unit is written but not released yet. It stays hidden until it has
          been run end to end and checked, so nothing here is half-finished when
          you get to it.
        </p>
      </div>

      <Link
        href={backHref}
        className="mt-8 inline-flex items-center gap-2 font-medium text-blade transition-colors hover:text-blade-dim"
      >
        <ArrowIcon className="h-4 w-4 rotate-180" />
        {backLabel}
      </Link>
    </div>
  );
}
