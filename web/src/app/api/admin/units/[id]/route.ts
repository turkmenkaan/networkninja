/**
 * POST /api/admin/units/[id] — save a unit's MDX and editable metadata.
 *
 * Body: { mdx, meta?: EditableMeta, draftOnly?: boolean }
 * 200:  { ok: true, writes: FileWrite[] }
 * 400:  { ok: false, issues: ValidationIssue[] }  (nothing was written)
 * 404:  panel disabled in this environment, or caller is not an admin
 *
 * Writes files, so this only functions where content/ is real and writable:
 * local `npm run dev` (adminContentWritesEnabled). Status changes go through
 * ./status/route.ts instead. See lib/admin/guard.ts.
 */
import { NextResponse } from "next/server";
import {
  adminContentWritesEnabled,
  adminPanelEnabled,
  requireAdmin,
} from "@/lib/admin/guard";
import { validateMdx } from "@/lib/admin/validate";
import {
  clearDraft,
  patchUnitMeta,
  writeDraft,
  writeUnitMdx,
  type EditableMeta,
} from "@/lib/admin/content-writer";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  // A 404 rather than a 403: outside local dev this route does not exist. The
  // panel itself runs in production (for status), but content/ is not in the
  // deployed bundle and the filesystem is read-only, so file writes stay local.
  if (!adminPanelEnabled() || !adminContentWritesEnabled()) {
    return new NextResponse(null, { status: 404 });
  }
  const admin = await requireAdmin();
  if (!admin) return new NextResponse(null, { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const record = (body ?? {}) as Record<string, unknown>;
  const mdx = typeof record.mdx === "string" ? record.mdx : null;
  if (mdx == null) {
    return NextResponse.json({ ok: false, error: "Missing content." }, { status: 400 });
  }

  // A draft save is a keystroke-level autosave: it feeds the preview pane and
  // survives a closed tab, so it is deliberately NOT validated.
  if (record.draftOnly === true) {
    try {
      writeDraft(params.id, mdx);
      return NextResponse.json({ ok: true, writes: [] });
    } catch (e) {
      return NextResponse.json(
        { ok: false, error: (e as Error).message },
        { status: 400 },
      );
    }
  }

  const issues = validateMdx(mdx);
  if (issues.length > 0) {
    // Nothing is written when validation fails: a refused save leaves the file
    // exactly as it was.
    return NextResponse.json({ ok: false, issues }, { status: 400 });
  }

  const writes = [writeUnitMdx(params.id, mdx)];

  const rawMeta = record.meta as Partial<EditableMeta> | undefined;
  if (rawMeta && typeof rawMeta === "object") {
    const patch: Partial<EditableMeta> = {};
    if (typeof rawMeta.title === "string") patch.title = rawMeta.title.trim();
    if (typeof rawMeta.summary === "string") patch.summary = rawMeta.summary.trim();
    if (typeof rawMeta.difficulty === "string") patch.difficulty = rawMeta.difficulty;
    if (Number.isFinite(Number(rawMeta.estimated_minutes))) {
      patch.estimated_minutes = Number(rawMeta.estimated_minutes);
    }
    if (Array.isArray(rawMeta.tags)) {
      patch.tags = rawMeta.tags.map(String).map((t) => t.trim()).filter(Boolean);
    }
    if (Object.keys(patch).length > 0) writes.push(patchUnitMeta(params.id, patch));
  }

  // The draft has been promoted into the real file; drop it so the editor stops
  // reporting unsaved work.
  if (writes.every((w) => w.status === "written")) clearDraft(params.id);

  const failed = writes.some((w) => w.status === "failed");
  return NextResponse.json({ ok: !failed, writes }, { status: failed ? 500 : 200 });
}
