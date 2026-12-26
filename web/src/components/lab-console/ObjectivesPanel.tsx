/** The lab's objectives, and a button that checks them on the running nodes. */
import { useEffect, useState } from "react";
import { evaluate, type Verdict } from "../../lib/grading/check";
import type { Objective } from "../../lib/content/types";
import type { LabConnection } from "./connection";

type Result = "checking" | (Verdict & { error?: boolean });

export function ObjectivesPanel({
  connection,
  lab,
  objectives,
  page,
  disabled,
}: {
  connection: LabConnection;
  lab: string;
  objectives: Objective[];
  /** The lab's page on the website. */
  page?: string;
  /** Why nothing can be checked right now. */
  disabled?: string;
}) {
  const [results, setResults] = useState<Record<string, Result>>({});
  // A stopped lab's results say nothing about the next one.
  useEffect(() => {
    if (disabled) setResults({});
  }, [disabled]);

  async function check(objective: Objective) {
    const report = (result: Result) => setResults((r) => ({ ...r, [objective.id]: result }));
    report("checking");
    try {
      const { node, command } = objective.check ?? {};
      if (!node || !command) throw new Error("This objective has no check.");
      const { stdout, stderr } = await connection.exec(lab, node, command);
      report(evaluate(objective.check!, stdout, stderr));
    } catch (e) {
      report({ passed: false, error: true, detail: `Could not check: ${(e as Error).message}` });
    }
  }

  const passed = objectives.filter((o) => isPassed(results[o.id])).length;
  const checking = objectives.some((o) => results[o.id] === "checking");

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-ink-line px-4 py-2.5">
        <h2 className="font-semibold">
          Objectives{" "}
          <span className="ml-1 text-sm font-normal text-paper-muted">
            {passed} of {objectives.length} met
          </span>
        </h2>
        <button
          type="button"
          onClick={() => objectives.forEach((o) => void check(o))}
          disabled={checking || !!disabled}
          className="rounded-lg bg-blade px-3 py-1.5 text-sm font-semibold text-ink hover:bg-blade/85 disabled:cursor-not-allowed disabled:bg-ink-line disabled:text-paper-faint"
        >
          {checking ? "Checking" : "Check all"}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p role="status" className="px-4 pt-3 text-sm text-paper-muted empty:hidden">
          {disabled ??
            (passed === objectives.length ? (
              <>
                All objectives are met.{" "}
                {page ? (
                  <a href={page} target="_blank" rel="noreferrer" className="text-blade underline underline-offset-4">
                    Finish on the lab page
                  </a>
                ) : null}
              </>
            ) : null)}
        </p>
        <ul className="divide-y divide-ink-line">
          {objectives.map((o) => (
            <Row key={o.id} objective={o} result={results[o.id]} disabled={!!disabled} onCheck={() => void check(o)} />
          ))}
        </ul>
      </div>
    </div>
  );
}

const isPassed = (result?: Result) => typeof result === "object" && result.passed;

function Row({
  objective,
  result,
  disabled,
  onCheck,
}: {
  objective: Objective;
  result?: Result;
  disabled: boolean;
  onCheck: () => void;
}) {
  const checking = result === "checking";
  const verdict = typeof result === "object" ? result : undefined;
  return (
    <li className="flex gap-3 px-4 py-3.5 text-sm">
      <Mark result={result} />
      <div className="min-w-0 flex-1">
        <p className="leading-relaxed [overflow-wrap:anywhere]">{objective.description}</p>
        <div aria-live="polite">
          {verdict?.detail ? (
            <p className={`mt-1.5 [overflow-wrap:anywhere] ${verdict.error ? "text-ember" : "text-sakura"}`}>
              {verdict.detail}
            </p>
          ) : null}
        </div>
        <div className="mt-2 flex flex-wrap items-start gap-x-4 gap-y-1 text-paper-muted">
          <button
            type="button"
            onClick={onCheck}
            disabled={checking || disabled}
            className="text-blade hover:underline disabled:cursor-not-allowed disabled:text-paper-faint disabled:no-underline"
          >
            {checking ? "Checking" : verdict ? "Check again" : "Check"}
          </button>
          {objective.hint ? (
            <details className="open:basis-full">
              <summary className="cursor-pointer hover:text-paper">Hint</summary>
              <p className="mt-1.5 leading-relaxed">{objective.hint}</p>
            </details>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function Mark({ result }: { result?: Result }) {
  const [label, style, path] =
    result === "checking"
      ? ["Checking", "border-blade-dim motion-safe:animate-pulse", ""]
      : isPassed(result)
        ? ["Met", "border-blade bg-blade text-ink", "M3 6.5l2.2 2.2L9.2 3.8"]
        : typeof result === "object" && !result.error
          ? ["Not met", "border-sakura text-sakura", "M4 4l4 4M8 4l-4 4"]
          : ["Not checked", "border-paper-faint", ""];
  return (
    <span
      role="img"
      aria-label={label}
      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${style}`}
    >
      <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
        <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
