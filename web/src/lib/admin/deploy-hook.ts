/**
 * Asking Vercel to rebuild, because a status change only reaches readers through
 * a build.
 *
 * The database write is the commit; this is a courier. Every function here
 * refuses to throw, and a failure is reported rather than raised, because a
 * status change that saved correctly must not be reported as failed just
 * because the notification did not land. Recovery is always available: the
 * panel's Trigger rebuild button, any push to main, or a redeploy from Vercel.
 * All three re-run the prebuild generator and pick up whatever the database
 * says.
 *
 * VERCEL_DEPLOY_HOOK_URL is a bearer URL: anyone holding it can start
 * unlimited production builds. Server-only, never NEXT_PUBLIC_, and deliberately
 * left unset locally so `npm run dev` cannot deploy anything.
 */

export type RebuildOutcome = "triggered" | "skipped" | "failed";

/** Minimum gap between hooks, so publishing five units does not start five builds. */
const DEBOUNCE_MS = 20_000;

// Per-instance, like lib/rate-limit.ts: serverless instances do not share
// memory, so this blunts accidental storms rather than guaranteeing anything.
// Vercel also cancels superseded builds on the same branch, so the worst case is
// wasted build minutes and never a wrong result.
let lastFiredAt = 0;

export async function triggerRebuild(reason: string): Promise<RebuildOutcome> {
  const url = process.env.VERCEL_DEPLOY_HOOK_URL;

  // Not an error: no hook configured is a deployment choice (and the normal
  // state locally). The caller reports it so the UI can say a redeploy is
  // needed rather than implying the change is live.
  if (!url) return "skipped";

  const now = Date.now();
  if (now - lastFiredAt < DEBOUNCE_MS) return "triggered";

  try {
    const res = await fetch(url, {
      method: "POST",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return "failed";
    lastFiredAt = now;
    return "triggered";
  } catch {
    // Network error, DNS failure, timeout, or a malformed URL.
    return "failed";
  }
}

/** Whether a rebuild can be triggered from here at all. */
export function deployHookConfigured(): boolean {
  return Boolean(process.env.VERCEL_DEPLOY_HOOK_URL);
}
