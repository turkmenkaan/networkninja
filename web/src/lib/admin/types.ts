/**
 * Shared admin-panel shapes, deliberately free of runtime imports.
 *
 * content-writer.ts imports node:fs and validate.ts is server-side, but the
 * editor, verify sheet and palette are client components that need these types.
 * Keeping them here means a client bundle never even type-references a module
 * that touches the filesystem. Same reasoning as isLive() living in
 * lib/content/types.ts rather than in paths.ts.
 */

/** Editable meta.yaml fields. Everything else is left alone by the panel. */
export interface EditableMeta {
  title: string;
  summary: string;
  estimated_minutes: number;
  difficulty: string;
  tags: string[];
}

/** One planned or completed file write, as shown in the verify sheet. */
export interface FileWrite {
  /** Repo-relative, for display. */
  file: string;
  detail: string;
  status: "pending" | "written" | "failed" | "skipped";
  error?: string;
}

/** A problem found in unit MDX before saving. */
export interface ValidationIssue {
  line: number;
  message: string;
  /** The offending source line, quoted back in the UI. */
  excerpt: string;
}
