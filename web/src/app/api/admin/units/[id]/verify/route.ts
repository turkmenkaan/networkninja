/**
 * POST /api/admin/units/[id]/verify — flip a unit to `verified`.
 *
 * Body: { note }
 * 200:  { ok: true,  writes: FileWrite[] }
 * 207:  { ok: false, writes: FileWrite[] }  (partial: some files changed)
 * 400:  { ok: false, error }                (no note, or wrong current status)
 * 404:  panel disabled in this environment, or caller is not an admin
 *
 * Writes meta.yaml, EVERY path manifest listing the unit, and a verification
 * report, because status is duplicated and the manifest is the authoritative
 * half (content/README.md:43). A partial result is reported per file rather
 * than collapsed into one error: a half-applied verify is the specific bug this
 * flow exists to prevent, so the UI has to be able to show which files moved.
 */
import { NextResponse } from "next/server";
import { requireAdmin, adminPanelEnabled } from "@/lib/admin/guard";
import { getAdminUnit } from "@/lib/admin/units";
import { applyVerify } from "@/lib/admin/content-writer";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  if (!adminPanelEnabled()) return new NextResponse(null, { status: 404 });
  const admin = await requireAdmin();
  if (!admin) return new NextResponse(null, { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const note = typeof (body as Record<string, unknown>)?.note === "string"
    ? ((body as Record<string, unknown>).note as string).trim()
    : "";

  // SKILL.md section 6: no recorded run, no verified. The note is the record.
  if (!note) {
    return NextResponse.json(
      {
        ok: false,
        error: "A note is required: no recorded run, no verified.",
      },
      { status: 400 },
    );
  }

  const row = getAdminUnit(params.id);
  if (!row || !row.meta) {
    return NextResponse.json(
      { ok: false, error: "Unknown unit." },
      { status: 404 },
    );
  }
  if (row.metaStatus === "verified") {
    return NextResponse.json(
      { ok: false, error: "Already verified." },
      { status: 400 },
    );
  }
  if (row.metaStatus !== "published") {
    return NextResponse.json(
      {
        ok: false,
        error: `Only a published unit can be verified; this one is ${row.metaStatus ?? "unknown"}.`,
      },
      { status: 400 },
    );
  }

  const writes = applyVerify({
    unitId: params.id,
    unitTitle: row.meta.title,
    unitType: row.meta.type === "lab" ? `lab, ${row.meta.mode ?? "guided"}` : "lesson",
    note,
    author: admin.handle ?? admin.email ?? "admin",
  });

  const failed = writes.filter((w) => w.status === "failed");
  if (failed.length > 0) {
    const wrote = writes.filter((w) => w.status === "written").length;
    // 207: some files changed and some did not. The client shows the well with
    // each line marked, so a partial state is never invisible.
    return NextResponse.json({ ok: false, writes }, { status: wrote > 0 ? 207 : 500 });
  }

  return NextResponse.json({ ok: true, writes });
}
