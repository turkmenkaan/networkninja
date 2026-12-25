/**
 * Authorization for the local authoring panel.
 *
 * Two separate questions, and they now have different answers:
 *
 *   1. May the panel run here at all? Yes wherever it can establish identity,
 *      which since publish state moved into the database includes production:
 *      releasing a unit is a database write, and the deployed site is where you
 *      want to do it. Gated on Supabase env being present, so a misconfigured
 *      deployment has no panel rather than a broken one.
 *   2. May it write CONTENT FILES here? Only under `npm run dev`. content/ is
 *      not in the deployed bundle (Next's tracer cannot see the CONTENT_DIR
 *      expression in lib/content/paths.ts) and a lambda filesystem is read-only,
 *      so MDX editing stays local rather than failing halfway through a write.
 *
 * Identity is required for both: the signed-in Supabase user must appear in
 * `admin_users`.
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
import { localMockEnabled } from "@/lib/unit-status/local-mock";

export interface AdminUser {
  id: string;
  email: string | null;
  handle: string | null;
}

/**
 * Whether the panel may run in this environment at all. Exported so pages and
 * routes can `notFound()` early.
 *
 * Env-based rather than `NODE_ENV !== "production"`, which is what it used to
 * be: the panel now ships to the deployed site, where its job is to flip
 * publish state in the database. Failing on missing env is the safe direction,
 * because without the secret key there is no way to check the allowlist and so
 * no way to authorize anyone.
 */
export function adminPanelEnabled(): boolean {
  if (localMockEnabled()) return true;
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY,
  );
}

/**
 * Whether the panel may write to content/ here. Local dev only.
 *
 * Guards the MDX editor, the draft autosave and the preview pane. Everything
 * status-related is a database write and is NOT gated on this.
 */
export function adminContentWritesEnabled(): boolean {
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

  // Dev-only stand-in, never reachable under next build/start: see
  // lib/unit-status/local-mock.ts for why the NODE_ENV check is strict.
  if (localMockEnabled()) {
    return { id: "00000000-0000-0000-0000-000000000000", email: null, handle: "local-mock" };
  }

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
