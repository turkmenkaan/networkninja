"use client";

/**
 * "Trigger rebuild": the recovery path when a status change saved but its
 * deploy hook was skipped or failed, and the way to ship a batch in one build.
 */
import { useState } from "react";
import { rebuildMessage, type RebuildOutcome } from "@/lib/admin/rebuild-copy";

export function RebuildButton({
  hookConfigured,
  pendingCount,
}: {
  hookConfigured: boolean;
  pendingCount: number;
}) {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<RebuildOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/rebuild", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) setOutcome(data.rebuild as RebuildOutcome);
      else setError(`Rebuild request failed (${res.status}).`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button
        type="button"
        onClick={() => void run()}
        disabled={busy || !hookConfigured}
        title={
          hookConfigured
            ? undefined
            : "VERCEL_DEPLOY_HOOK_URL is not set in this environment."
        }
        className="rounded-lg border border-blade/30 bg-blade/10 px-3.5 py-2 font-mono text-xs uppercase tracking-[0.12em] text-blade transition-colors hover:bg-blade/20 disabled:cursor-not-allowed disabled:border-ink-line disabled:bg-transparent disabled:text-paper-faint"
      >
        {busy ? "Requesting" : "Trigger rebuild"}
        {pendingCount > 0 && !busy ? ` (${pendingCount} pending)` : ""}
      </button>
      {!hookConfigured && (
        <span className="max-w-xs text-right font-mono text-[0.7rem] text-paper-faint">
          No deploy hook here. Changes go live on the next deploy.
        </span>
      )}
      {outcome && (
        <span role="status" className="max-w-sm text-right text-xs text-paper-muted">
          {rebuildMessage(outcome, false)}
        </span>
      )}
      {error && (
        <span role="alert" className="text-xs text-sakura">
          {error}
        </span>
      )}
    </div>
  );
}
