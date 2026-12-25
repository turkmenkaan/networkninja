/**
 * POST /api/admin/rebuild — ask Vercel for a production build.
 *
 * The recovery path for a status change whose deploy hook was skipped or failed,
 * and the way to ship several changes as one build. The build re-runs the
 * prebuild generator, which bakes whatever public.unit_status says right now.
 *
 * 200: { ok: true, rebuild: "triggered" | "skipped" | "failed" }
 * 404: panel disabled here, or caller not an admin
 *
 * Guarded here because the middleware matcher excludes api/.
 */
import { NextResponse } from "next/server";
import { adminPanelEnabled, requireAdmin } from "@/lib/admin/guard";
import { triggerRebuild } from "@/lib/admin/deploy-hook";

export const dynamic = "force-dynamic";

export async function POST() {
  if (!adminPanelEnabled()) return new NextResponse(null, { status: 404 });
  const admin = await requireAdmin();
  if (!admin) return new NextResponse(null, { status: 404 });

  const rebuild = await triggerRebuild(
    `manual rebuild from /admin by ${admin.handle ?? admin.email ?? "admin"}`,
  );
  return NextResponse.json({ ok: true, rebuild });
}
