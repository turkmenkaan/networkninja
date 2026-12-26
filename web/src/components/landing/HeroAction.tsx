"use client";

/**
 * The hero's main action. New visitors are sent to their first lab; anyone with
 * saved progress gets a way back to their next unit instead. The server always
 * renders the new-visitor version, and both are two lines tall so the swap
 * doesn't move the page.
 */
import Link from "next/link";
import { ArrowIcon } from "@/components/ui";
import { pathToResume, type ResumePath } from "@/lib/progress/resume";
import { useProgress } from "@/lib/progress/useProgress";

export function HeroAction({
  firstLabId,
  paths,
}: {
  firstLabId: string;
  paths: ResumePath[];
}) {
  const { state } = useProgress();
  const resume = pathToResume(state, paths);

  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
      <Link
        href={`/units/${resume ? resume.unit.id : firstLabId}`}
        className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blade px-6 py-3 font-semibold text-ink transition-colors hover:bg-[#7debd5]"
      >
        {resume ? "Continue learning" : "Run your first lab"}
        <ArrowIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
      </Link>
      {resume ? (
        <span className="min-w-0 max-w-full text-sm leading-snug text-paper-muted sm:max-w-[14rem]">
          Next in {resume.path.title}:
          <span className="block truncate text-paper">{resume.unit.title}</span>
        </span>
      ) : (
        <span className="text-sm leading-snug text-paper-muted">
          Free, no account.
          <br />
          Needs Docker and Containerlab.
        </span>
      )}
    </div>
  );
}
