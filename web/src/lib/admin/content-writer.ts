/**
 * The only place in the app that WRITES content files.
 *
 * Edits are deliberately surgical rather than "parse, mutate, re-serialize": a
 * dozen unit meta.yaml files carry hand-written comments (see
 * content/units/snmp-observe-a-walk/meta.yaml), and a parse/stringify round
 * trip silently deletes them, so meta.yaml is edited through the yaml Document
 * API, which preserves comments and formatting.
 *
 * Local dev only: callers gate on adminContentWritesEnabled() (lib/admin/
 * guard.ts), because content/ is not in the deployed bundle.
 *
 * Server-only (node:fs). Never import into a client component.
 */
import fs from "node:fs";
import path from "node:path";
import { parseDocument } from "yaml";
import { CONTENT_DIR } from "@/lib/content/paths";
import type { EditableMeta, FileWrite } from "@/lib/admin/types";

export type { EditableMeta, FileWrite };

const UNITS_DIR = path.join(CONTENT_DIR, "units");
const PATHS_DIR = path.join(CONTENT_DIR, "paths");
/** Repo root, derived from the content dir so it honors a CONTENT_DIR override. */
const REPO_ROOT = path.resolve(CONTENT_DIR, "..");
/** Unsaved editor drafts. Gitignored; process.cwd() is web/ under next dev. */
const DRAFTS_DIR = path.join(process.cwd(), ".admin-drafts");

const unitDir = (id: string) => path.join(UNITS_DIR, id);
const rel = (abs: string) => path.relative(REPO_ROOT, abs);

/** Reject anything that could escape the units directory. */
function assertSafeId(id: string): void {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new Error(`Refusing to touch an unsafe unit id: ${id}`);
  }
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export function readUnitMdx(id: string): string | null {
  assertSafeId(id);
  try {
    return fs.readFileSync(path.join(unitDir(id), "content.mdx"), "utf8");
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

const draftPath = (id: string) => path.join(DRAFTS_DIR, `${id}.mdx`);

export function readDraft(id: string): string | null {
  assertSafeId(id);
  try {
    return fs.readFileSync(draftPath(id), "utf8");
  } catch {
    return null;
  }
}

export function writeDraft(id: string, mdx: string): void {
  assertSafeId(id);
  fs.mkdirSync(DRAFTS_DIR, { recursive: true });
  fs.writeFileSync(draftPath(id), mdx, "utf8");
}

export function clearDraft(id: string): void {
  assertSafeId(id);
  try {
    fs.unlinkSync(draftPath(id));
  } catch {
    // No draft to clear.
  }
}

// ---------------------------------------------------------------------------
// Writing content and metadata
// ---------------------------------------------------------------------------

export function writeUnitMdx(id: string, mdx: string): FileWrite {
  assertSafeId(id);
  const file = path.join(unitDir(id), "content.mdx");
  try {
    fs.writeFileSync(file, mdx.endsWith("\n") ? mdx : `${mdx}\n`, "utf8");
    return { file: rel(file), detail: "content updated", status: "written" };
  } catch (e) {
    return {
      file: rel(file),
      detail: "content updated",
      status: "failed",
      error: (e as Error).message,
    };
  }
}

/**
 * Patch fields in a unit's meta.yaml through the Document API, so comments,
 * key order and spacing survive. Only keys present in `patch` are touched.
 */
export function patchUnitMeta(
  id: string,
  patch: Partial<EditableMeta>,
): FileWrite {
  assertSafeId(id);
  const file = path.join(unitDir(id), "meta.yaml");
  const detail = "metadata updated";
  try {
    const doc = parseDocument(fs.readFileSync(file, "utf8"));
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      doc.setIn([key], value);
    }
    // Serializer options matter as much as the Document API here. By default
    // toString() folds long scalars at ~80 columns and pads flow collections
    // ([a, b] becomes [ a, b ]), so a one-field edit rewrites most of the file.
    // These two options keep the output byte-identical apart from the value
    // actually changed, which is what makes a save show a one-line git diff.
    fs.writeFileSync(
      file,
      doc.toString({ lineWidth: 0, flowCollectionPadding: false }),
      "utf8",
    );
    return { file: rel(file), detail, status: "written" };
  } catch (e) {
    return { file: rel(file), detail, status: "failed", error: (e as Error).message };
  }
}

// Status is NOT written here. Publish, unpublish and verify are database
// writes (lib/unit-status/store.ts via /api/admin/units/[id]/status), in every
// environment. The file-based verify that used to live here (meta.yaml + every
// manifest + a docs/verification report) was removed so the two could not
// disagree: a DB override always wins over files, so a file verify on a unit
// with an override would have silently done nothing. See docs/admin-panel.md.
