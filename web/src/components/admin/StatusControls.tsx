"use client";

/**
 * Publish / Unpublish / Hide / Verify for one unit, plus what happened.
 *
 * Every button is a database write through /api/admin/units/[id]/status, in
 * every environment, so these controls work on the deployed site where MDX
 * editing is off. Which buttons show depends on the status the NEXT build will
 * serve (targetStatus), not on what is live now: if you just unpublished
 * something and the deploy has not landed, the sensible next action is
 * Publish, not Unpublish again.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PublishStatus } from "@/lib/content/types";
import { rebuildMessage, type RebuildOutcome } from "@/lib/admin/rebuild-copy";
import { VerifySheet } from "./VerifySheet";

type Action = "publish" | "unpublish" | "hide";

const LABEL: Record<Action, string> = {
  publish: "Publish",
  unpublish: "Unpublish",
  hide: "Hide as draft",
};

const HINT: Record<Action, string> = {
  publish: "Make it live: listed, linked and indexed.",
  unpublish: "Back to planned: a coming-soon page, not indexed.",
  hide: "Draft: 404 and listed nowhere.",
};

export function StatusControls({
  unitId,
  unitTitle,
  targetStatus,
  storeOk,
  compact = false,
}: {
  unitId: string;
  unitTitle: string;
  targetStatus: PublishStatus;
  /** False when the status store could not be read; every control is disabled. */
  storeOk: boolean;
  /** List rows: fewer buttons, no Hide, no success message. */
  compact?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<Action | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const live = targetStatus === "published" || targetStatus === "verified";
  const actions: Action[] = [];
  if (!live) actions.push("publish");
  if (live) actions.push("unpublish");
  if (!compact && targetStatus !== "draft") actions.push("hide");

  async function run(action: Action) {
    if (
      action === "hide" &&
      !window.confirm(`Hide ${unitId}? Its page will 404 after the next deploy.`)
    ) {
      return;
    }
    setBusy(action);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/units/${unitId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        const outcome = data.rebuild as RebuildOutcome;
        // List rows rely on the LiveState pill after the refresh: rows move
        // between sections, so a transient message would land on the wrong one.
        if (!compact) setMessage(`Now ${data.status}. ${rebuildMessage(outcome)}`);
        router.refresh();
      } else {
        setError(data.error ?? `Failed (${res.status}).`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const btn =
    "rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const tone: Record<Action, string> = {
    publish: "border-blade/40 bg-blade/10 text-blade hover:bg-blade/20",
    unpublish: "border-ink-line text-paper-muted hover:border-ember/50 hover:text-ember",
    hide: "border-ink-line text-paper-faint hover:border-sakura/50 hover:text-sakura",
  };

  return (
    <div className={compact ? "flex flex-col items-end gap-1" : "space-y-3"}>
      <div className="flex flex-wrap items-center gap-2">
        {actions.map((a) => (
          <button
            key={a}
            type="button"
            disabled={!storeOk || busy != null}
            onClick={() => void run(a)}
            title={storeOk ? HINT[a] : "The status store could not be read."}
            className={`${btn} ${tone[a]}`}
          >
            {busy === a ? "Saving" : LABEL[a]}
          </button>
        ))}
        {!compact && (
          <VerifySheet
            unitId={unitId}
            unitTitle={unitTitle}
            disabled={!storeOk || targetStatus !== "published"}
            disabledReason={
              !storeOk
                ? "The status store could not be read."
                : targetStatus === "verified"
                  ? "Already verified."
                  : `Only a published unit can be verified; this one is ${targetStatus}.`
            }
          />
        )}
      </div>
      {message && (
        <p role="status" className="text-sm text-paper-muted">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-sakura">
          {error}
        </p>
      )}
    </div>
  );
}
