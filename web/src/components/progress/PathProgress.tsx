"use client";

/**
 * Overall path progress bar, plus a link to the learner's next unit. Client island: reads completion counts from the
 * progress store (localStorage today, Postgres later — see lib/progress/store.ts).
 */
import Link from "next/link";
import { ArrowIcon } from "@/components/ui";
import {
  countTouched,
  nextUnit,
  type ResumeUnit,
} from "@/lib/progress/resume";
import { useProgress } from "@/lib/progress/useProgress";
import { countComplete } from "@/lib/progress/store";

export function PathProgress({ units }: { units: ResumeUnit[] }) {
  const { state } = useProgress();
  const total = units.length;
  const done = countComplete(
    state,
    units.map((u) => u.id),
  );
  const next = nextUnit(state, units);
  const begun = countTouched(state, units) > 0;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  return (
    <div className="rounded-2xl border border-ink-line bg-ink-raised/60 p-5 shadow-panel">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-xs uppercase tracking-[0.18em] text-paper-faint">
          Your progress
        </span>
        <span className="font-display text-sm font-semibold text-paper">
          {done}
          <span className="text-paper-faint"> / {total} units</span>
        </span>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-ink-inset"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Path completion"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-blade-dim to-blade transition-[width] duration-500 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-2 font-mono text-[0.7rem] text-paper-faint">
        {pct}% complete · saved in this browser
      </p>
      {next ? (
        <Link
          href={`/units/${next.id}`}
          className="group mt-4 flex items-center justify-between gap-3 rounded-xl bg-blade px-4 py-3 text-ink transition-colors hover:bg-[#7debd5]"
        >
          <span className="min-w-0">
            <span className="block text-sm font-semibold">
              {begun ? "Continue" : "Start here"}
            </span>
            <span className="block truncate text-sm">{next.title}</span>
          </span>
          <ArrowIcon className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
        </Link>
      ) : (
        <p className="mt-4 text-sm font-medium text-blade">
          You&apos;ve finished every unit in this path.
        </p>
      )}
    </div>
  );
}
