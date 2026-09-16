/**
 * Authorization for the local authoring panel.
 *
 * Two independent gates, both of which must pass:
 *
 *   1. Environment. The panel writes to content/, which only exists and is only
 *      writable under `npm run dev`. In a deployed lambda the directory is not
 *      in the bundle at all and the filesystem is read-only, so the panel is
 *      switched off entirely rather than failing halfway through a write.
 *   2. Identity. The signed-in Supabase user must appear in `admin_users`.
 *
 * The middleware matcher excludes `api/` (see web/src/middleware.ts), so every
 * admin route calls requireAdmin() itself. There is no middleware redirect to
 * lean on, and RLS cannot help here: admin_users has no policies, so the check
 * below is the whole security boundary.
 *
 * Server-only: imports the secret-key client. Never import into a client file.
 */
import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/ssr-server";
import { getServiceClient } from "@/lib/supabase/server";

export interface AdminUser {
  id: string;
  email: string | null;
  handle: string | null;
}

/**
 * Whether the panel may run in this environment at all. Exported so pages and
 * routes can `notFound()` early, keeping /admin off the deployed site.
 */
export function adminPanelEnabled(): boolean {
  return process.env.NODE_ENV !== "production";
}

/**
 * The signed-in admin, or null. Cached per request so a page and its children
 * can all ask without repeating the round trips.
 *
 * Returns null (never throws) for every failure mode: panel disabled, missing
 * Supabase env, no session, not on the allowlist. Callers treat null as "show
 * nothing".
 */
export const requireAdmin = cache(async (): Promise<AdminUser | null> => {
  if (!adminPanelEnabled()) return null;

  let userId: string;
  let email: string | null = null;
  let handle: string | null = null;
  try {
    const supabase = createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    userId = user.id;
    email = user.email ?? null;
    const meta = user.user_metadata as { user_name?: string } | null;
    handle = meta?.user_name ?? null;
  } catch {
    // No auth env configured, or no readable session cookie.
    return null;
  }

  try {
    const { data, error } = await getServiceClient()
      .from("admin_users")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data) return null;
  } catch {
    // No secret key configured, or the table does not exist yet.
    return null;
  }

  return { id: userId, email, handle };
});
