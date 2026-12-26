/**
 * POST /api/admin/units/[id]/status — publish, unpublish, hide or verify a unit.
 *
 * Body: { action: "publish" | "unpublish" | "hide" | "verify",
 *         verdict?: "pass" | "partial", note?: string }
 *
 *   publish    -> published   live, listed, indexed
 *   unpublish  -> planned     "coming soon" holding page, not indexed
 *   hide       -> draft       404, listed nowhere
 *   verify     -> verified    only from published; verdict and note required
 *
 * 200: { ok: true, unitId, status, previous, rebuild }
 *      `rebuild` is "triggered" | "skipped" | "failed". The status is SAVED in
 *      all three cases; it reaches readers on the next deploy. "skipped" means
 *      no VERCEL_DEPLOY_HOOK_URL here, "failed" means the hook did not answer.
 * 400: { ok: false, error }   invalid action, transition or verify evidence
 * 404: panel disabled here, caller not an admin, or unknown unit
 * 503: { ok: false, error }   the status store could not be read or written
 *
 * This is the ONLY way the panel changes status, in every environment
 * (docs/admin-panel.md). It writes the database, never content files, so it is
 * not gated on adminContentWritesEnabled().
 *
 * The middleware matcher excludes api/, so the guard call below is the whole
 * security boundary for this route.
 */
import { NextResponse } from "next/server";
import { adminPanelEnabled, requireAdmin } from "@/lib/admin/guard";
import { isSafeUnitId } from "@/lib/admin/ids";
import { fileStatusOf } from "@/lib/admin/units";
import { triggerRebuild } from "@/lib/admin/deploy-hook";
import {
  isStatusVerdict,
  listStatusOverrides,
  setUnitStatus,
} from "@/lib/unit-status/store";
import type { PublishStatus } from "@/lib/content/types";

export const dynamic = "force-dynamic";

const ACTIONS: Record<string, PublishStatus> = {
  publish: "published",
  unpublish: "planned",
  hide: "draft",
  verify: "verified",
};

function fail(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  if (!adminPanelEnabled()) return new NextResponse(null, { status: 404 });
  const admin = await requireAdmin();
  if (!admin) return new NextResponse(null, { status: 404 });

  const unitId = params.id;
  const fileStatus = isSafeUnitId(unitId) ? fileStatusOf(unitId) : null;
  if (!fileStatus) return fail("Unknown unit.", 404);

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return fail("Invalid request.", 400);
  }

  const action = typeof body.action === "string" ? body.action : "";
  const target = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : undefined;
  if (!target) return fail("Unknown action.", 400);

  let overrides: Record<string, PublishStatus>;
  try {
    overrides = await listStatusOverrides();
  } catch (e) {
    return fail(
      `Could not read unit statuses: ${(e as Error).message}. Has migration 0006 been applied?`,
      503,
    );
  }
  const previousOverride = overrides[unitId] ?? null;
  const current = previousOverride ?? fileStatus;

  if (current === target) return fail(`Already ${target}.`, 400);
  // Verified is a claim about a published unit; it is not a way to publish.
  if (target === "verified" && current !== "published") {
    return fail(
      `Only a published unit can be verified; this one is ${current}. Publish it first.`,
      400,
    );
  }

  const verdict =
    target === "verified" && isStatusVerdict(body.verdict) ? body.verdict : null;
  const note = typeof body.note === "string" ? body.note : null;

  let result;
  try {
    result = await setUnitStatus({
      unitId,
      status: target,
      fromStatus: previousOverride,
      verdict,
      note,
      actorId: admin.id,
      actorHandle: admin.handle ?? admin.email,
    });
  } catch (e) {
    return fail((e as Error).message, 503);
  }
  if (result.status === "invalid") return fail(result.reason, 400);

  const rebuild = await triggerRebuild(`unit ${unitId}: ${current} -> ${target}`);

  return NextResponse.json({
    ok: true,
    unitId,
    status: target,
    previous: current,
    rebuild,
  });
}
