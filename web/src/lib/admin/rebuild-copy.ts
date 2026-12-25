/**
 * User-facing wording for a rebuild outcome. Client-safe: no runtime imports.
 *
 * The status write and the rebuild are separate on purpose (lib/admin/
 * deploy-hook.ts), so every message starts from "saved" and then says plainly
 * whether readers will see it soon or whether someone still has to deploy.
 */
import type { RebuildOutcome } from "./deploy-hook";

export type { RebuildOutcome };

export function rebuildMessage(outcome: RebuildOutcome, saved = true): string {
  const lead = saved ? "Saved. " : "";
  switch (outcome) {
    case "triggered":
      return `${lead}A production rebuild has started; the change is live when it finishes, usually in a few minutes.`;
    case "skipped":
      return `${lead}Not live yet: no deploy hook is configured here (VERCEL_DEPLOY_HOOK_URL). It goes live on the next deploy: a push to main, a redeploy in Vercel, or Trigger rebuild once the hook is set.`;
    case "failed":
      return `${lead}Not live yet: the deploy hook did not answer. Try Trigger rebuild, or redeploy from Vercel.`;
  }
}
