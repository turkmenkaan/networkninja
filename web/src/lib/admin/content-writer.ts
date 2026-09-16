/**
 * The only place in the app that WRITES content files.
 *
 * Everything here is deliberately surgical rather than "parse, mutate,
 * re-serialize". Two reasons:
 *
 *   - A dozen unit meta.yaml files carry hand-written comments (see
 *     content/units/snmp-observe-a-walk/meta.yaml). A parse/stringify round
 *     trip silently deletes them, so we edit through the yaml Document API,
 *     which preserves comments and formatting.
 *   - Path manifests use aligned single-line flow maps, e.g.
 *       - { id: netplus-osi-and-encapsulation,  status: published }
 *     where the padding aligns `status:` down the file. A YAML round trip
 *     reflows all 38 lines into block style, so manifest status is edited with
 *     a line-scoped replacement that keeps the padding untouched.
 *
 * Server-only (node:fs). Never import into a client component.
 */
import fs from "node:fs";
import path from "node:path";
import { parseDocument } from "yaml";
import { CONTENT_DIR } from "@/lib/content/paths";
import type { PublishStatus } from "@/lib/content/types";
import type { EditableMeta, FileWrite } from "@/lib/admin/types";

export type { EditableMeta, FileWrite };

const UNITS_DIR = path.join(CONTENT_DIR, "units");
const PATHS_DIR = path.join(CONTENT_DIR, "paths");
/** Repo root, derived from the content dir so it honors a CONTENT_DIR override. */
const REPO_ROOT = path.resolve(CONTENT_DIR, "..");
const VERIFICATION_DIR = path.join(REPO_ROOT, "docs", "verification");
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
  patch: Partial<EditableMeta> & { status?: PublishStatus },
): FileWrite {
  assertSafeId(id);
  const file = path.join(unitDir(id), "meta.yaml");
  const detail =
    patch.status != null ? `status -> ${patch.status}` : "metadata updated";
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

// ---------------------------------------------------------------------------
// Path manifests
// ---------------------------------------------------------------------------

/** Manifest entry for a unit: `- { id: <unit>, <padding> status: <value> }`. */
function entryPattern(unitId: string): RegExp {
  const escaped = unitId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^(\\s*-\\s*\\{\\s*id:\\s*${escaped}\\s*,\\s*status:\\s*)(\\w+)(\\s*\\})`);
}

/** Every manifest file that lists this unit, with the status it records. */
export function manifestsListing(unitId: string): { file: string; status: string }[] {
  assertSafeId(unitId);
  const pattern = entryPattern(unitId);
  const out: { file: string; status: string }[] = [];
  let names: string[];
  try {
    names = fs.readdirSync(PATHS_DIR).filter((f) => f.endsWith(".yaml"));
  } catch {
    return out;
  }
  for (const name of names) {
    const abs = path.join(PATHS_DIR, name);
    const lines = fs.readFileSync(abs, "utf8").split("\n");
    for (const line of lines) {
      const m = pattern.exec(line);
      if (m) {
        out.push({ file: abs, status: m[2] });
        break;
      }
    }
  }
  return out;
}

/**
 * Set a unit's status inside one manifest, preserving the line's alignment
 * padding (the capture group keeps everything up to the status value).
 */
export function setManifestStatus(
  manifestFile: string,
  unitId: string,
  status: PublishStatus,
): FileWrite {
  const pattern = entryPattern(unitId);
  const display = rel(manifestFile);
  try {
    const lines = fs.readFileSync(manifestFile, "utf8").split("\n");
    let from: string | null = null;
    const next = lines.map((line) => {
      const m = pattern.exec(line);
      if (!m || from !== null) return line;
      from = m[2];
      return line.replace(pattern, `$1${status}$3`);
    });
    if (from === null) {
      return {
        file: display,
        detail: "unit not listed here",
        status: "skipped",
      };
    }
    fs.writeFileSync(manifestFile, next.join("\n"), "utf8");
    return { file: display, detail: `${from} -> ${status}`, status: "written" };
  } catch (e) {
    return {
      file: display,
      detail: `-> ${status}`,
      status: "failed",
      error: (e as Error).message,
    };
  }
}

// ---------------------------------------------------------------------------
// Verification reports
// ---------------------------------------------------------------------------

export const verificationReportPath = (unitId: string) =>
  path.join(VERIFICATION_DIR, `${unitId}.md`);

/**
 * Write the report that justifies a `verified` flip. SKILL.md section 6 is
 * explicit that no recorded run means no verified, so this file is part of the
 * operation, not an optional extra. Headings follow the existing
 * docs/verification/bgp-labs-verification.md so the two read alike.
 */
export function writeVerificationReport(args: {
  unitId: string;
  unitTitle: string;
  unitType: string;
  note: string;
  author: string;
}): FileWrite {
  assertSafeId(args.unitId);
  const file = verificationReportPath(args.unitId);
  const today = new Date().toISOString().slice(0, 10);
  const body = `# Verification: ${args.unitTitle}

**Unit:** \`${args.unitId}\` (${args.unitType})
**Date:** ${today}
**Verified by:** ${args.author}
**Verdict:** **PASS**

## What was run

${args.note.trim()}

## Notes

Recorded from the admin panel when this unit was flipped to \`verified\`. Per
\`.claude/skills/network-ninja-module-creator/SKILL.md\` section 6, a clean static
or schema review is PARTIAL and does not earn \`verified\`; only a real run does.
If this unit's topology, configs or assertions change later, drop it back to
\`published\` until it has been run again.
`;
  try {
    fs.mkdirSync(VERIFICATION_DIR, { recursive: true });
    const existed = fs.existsSync(file);
    fs.writeFileSync(file, body, "utf8");
    return {
      file: rel(file),
      detail: existed ? "report replaced" : "new report",
      status: "written",
    };
  } catch (e) {
    return {
      file: rel(file),
      detail: "new report",
      status: "failed",
      error: (e as Error).message,
    };
  }
}

// ---------------------------------------------------------------------------
// The verify operation
// ---------------------------------------------------------------------------

/**
 * What a verify would touch, without touching anything. Drives the confirm
 * sheet: the point of the ceremony is seeing the blast radius first, and for a
 * unit shared across paths (lab-environment-setup sits in three manifests) that
 * radius is wider than it looks.
 */
export function planVerify(unitId: string, metaStatus: string): FileWrite[] {
  const planned: FileWrite[] = [
    {
      file: rel(path.join(unitDir(unitId), "meta.yaml")),
      detail: `${metaStatus} -> verified`,
      status: "pending",
    },
  ];
  for (const m of manifestsListing(unitId)) {
    planned.push({
      file: rel(m.file),
      detail: `${m.status} -> verified`,
      status: "pending",
    });
  }
  planned.push({
    file: rel(verificationReportPath(unitId)),
    detail: fs.existsSync(verificationReportPath(unitId))
      ? "report replaced"
      : "new report",
    status: "pending",
  });
  return planned;
}

/**
 * Apply the flip. Returns a result per file rather than throwing on the first
 * failure: a half-applied verify is the exact bug this panel exists to prevent,
 * so when it happens the caller must be able to show precisely which files
 * changed and which did not.
 */
export function applyVerify(args: {
  unitId: string;
  unitTitle: string;
  unitType: string;
  note: string;
  author: string;
}): FileWrite[] {
  const results: FileWrite[] = [
    patchUnitMeta(args.unitId, { status: "verified" }),
  ];
  for (const m of manifestsListing(args.unitId)) {
    results.push(setManifestStatus(m.file, args.unitId, "verified"));
  }
  results.push(writeVerificationReport(args));
  return results;
}
