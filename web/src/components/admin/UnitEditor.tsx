"use client";

/**
 * The editing surface: raw MDX on the left, a live preview of the draft on the
 * right, and the metadata that is worth fixing in place.
 *
 * Two deliberate choices:
 *   - The textarea is a plain textarea. A box dressed up as a code editor that
 *     cannot fold, jump or lint is worse than an honest one.
 *   - A validation failure never blanks the preview. It shows the last good
 *     render with a strip above it, so you keep your place while you fix it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { EditableMeta, FileWrite, ValidationIssue } from "@/lib/admin/types";
import { VerifySheet } from "./VerifySheet";

type SaveState = "saved" | "unsaved" | "saving" | "failed";

const DIFFICULTIES = ["beginner", "intermediate", "advanced"];

export function UnitEditor({
  unitId,
  initialMdx,
  initialMeta,
  hasDraft,
  verifyPlan,
  canVerify,
  verifyBlockedReason,
}: {
  unitId: string;
  initialMdx: string;
  initialMeta: EditableMeta;
  hasDraft: boolean;
  verifyPlan: FileWrite[];
  canVerify: boolean;
  verifyBlockedReason?: string;
}) {
  const router = useRouter();
  const [mdx, setMdx] = useState(initialMdx);
  const [meta, setMeta] = useState<EditableMeta>(initialMeta);
  const [saveState, setSaveState] = useState<SaveState>(hasDraft ? "unsaved" : "saved");
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Bumped after a draft lands so the preview iframe refetches.
  const [previewKey, setPreviewKey] = useState(0);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(async () => {
    setSaveState("saving");
    setSaveError(null);
    try {
      const res = await fetch(`/api/admin/units/${unitId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mdx, meta }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setIssues([]);
        setSaveState("saved");
        setPreviewKey((k) => k + 1);
        router.refresh();
        return;
      }
      if (Array.isArray(data.issues) && data.issues.length > 0) {
        setIssues(data.issues);
        setSaveState("unsaved");
        return;
      }
      setSaveError(data.error ?? `Save failed (${res.status}).`);
      setSaveState("failed");
    } catch (e) {
      setSaveError((e as Error).message);
      setSaveState("failed");
    }
  }, [mdx, meta, unitId, router]);

  // Autosave the draft (never validated) so the preview tracks what you typed
  // and a closed tab loses nothing.
  useEffect(() => {
    if (saveState === "saved") return;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => {
      void fetch(`/api/admin/units/${unitId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mdx, draftOnly: true }),
      })
        .then(() => setPreviewKey((k) => k + 1))
        .catch(() => {
          /* The preview just stays one edit behind. */
        });
    }, 400);
    return () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
    };
  }, [mdx, saveState, unitId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [save]);

  const touch = <K extends keyof EditableMeta>(key: K, value: EditableMeta[K]) => {
    setMeta((m) => ({ ...m, [key]: value }));
    setSaveState("unsaved");
  };

  return (
    <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* ---------------------------------------------------------------- left */}
      <div className="border-ink-line lg:border-r">
        <div className="sticky top-0 z-10 flex h-14 items-center justify-between gap-4 border-b border-ink-line bg-ink/95 px-5 backdrop-blur">
          <SaveIndicator state={saveState} />
          <div className="flex items-center gap-2">
            <kbd className="rounded border border-ink-line px-1.5 py-0.5 font-mono text-[0.68rem] text-paper-faint">
              Cmd S
            </kbd>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saveState === "saving" || saveState === "saved"}
              className="rounded-lg border border-blade/30 bg-blade/10 px-3 py-1.5 font-mono text-xs text-blade transition-colors hover:bg-blade/20 disabled:cursor-not-allowed disabled:border-ink-line disabled:bg-transparent disabled:text-paper-faint"
            >
              Save
            </button>
          </div>
        </div>

        <div className="space-y-5 px-5 py-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="title" className="sm:col-span-2">
              <input
                value={meta.title}
                onChange={(e) => touch("title", e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="summary" className="sm:col-span-2">
              <textarea
                value={meta.summary}
                onChange={(e) => touch("summary", e.target.value)}
                rows={2}
                className={`${inputClass} resize-y`}
              />
            </Field>
            <Field label="estimated minutes">
              <input
                type="number"
                min={1}
                value={meta.estimated_minutes}
                onChange={(e) => touch("estimated_minutes", Number(e.target.value))}
                className={inputClass}
              />
            </Field>
            <Field label="difficulty">
              <select
                value={meta.difficulty}
                onChange={(e) => touch("difficulty", e.target.value)}
                className={inputClass}
              >
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d} className="bg-ink-raised">
                    {d}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="tags, comma separated" className="sm:col-span-2">
              <input
                value={meta.tags.join(", ")}
                onChange={(e) =>
                  touch(
                    "tags",
                    e.target.value.split(",").map((t) => t.trim()).filter(Boolean),
                  )
                }
                className={inputClass}
              />
            </Field>
          </div>

          <Field label="content.mdx">
            <textarea
              value={mdx}
              onChange={(e) => {
                setMdx(e.target.value);
                setSaveState("unsaved");
              }}
              spellCheck={false}
              className="min-h-[60vh] w-full rounded-lg border border-ink-line bg-ink-inset px-4 py-3 font-mono text-[13px] leading-relaxed text-paper"
            />
          </Field>

          <div className="flex items-center justify-between gap-4 border-t border-ink-line pt-5">
            <VerifySheet
              unitId={unitId}
              unitTitle={meta.title}
              plan={verifyPlan}
              disabled={!canVerify || saveState !== "saved"}
              disabledReason={
                saveState !== "saved"
                  ? "Save your changes before verifying."
                  : verifyBlockedReason
              }
            />
          </div>
        </div>
      </div>

      {/* --------------------------------------------------------------- right */}
      <div>
        <div className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-ink-line bg-ink/95 px-5 font-mono text-xs text-paper-faint backdrop-blur">
          <span>preview</span>
          <span>renders through the real MDX pipeline</span>
        </div>

        {issues.length > 0 && (
          <div
            role="alert"
            className="border-b border-sakura/30 bg-sakura/10 px-5 py-4"
          >
            <p className="font-sans text-sm text-paper">
              Not saved. {issues.length === 1 ? "One problem" : `${issues.length} problems`} would
              break the build:
            </p>
            <ul className="mt-3 space-y-2">
              {issues.slice(0, 6).map((issue, i) => (
                <li key={i} className="text-sm text-paper-muted">
                  <span className="font-mono text-xs text-sakura">line {issue.line}</span>{" "}
                  {issue.message}
                  {issue.excerpt && <div className="overflow-x-auto rounded-lg border border-ink-line bg-ink-inset px-4 py-3 font-mono text-[0.8rem] leading-relaxed text-paper-muted whitespace-pre-wrap mt-1.5 break-words">{issue.excerpt}</div>}
                </li>
              ))}
            </ul>
            <p className="mt-3 font-mono text-xs text-paper-faint">
              The preview below still shows your last valid draft.
            </p>
          </div>
        )}

        {saveError && (
          <div role="alert" className="border-b border-sakura/30 bg-sakura/10 px-5 py-4">
            <p className="font-sans text-sm text-paper">{saveError}</p>
          </div>
        )}

        <iframe
          key={previewKey}
          src={`/admin/units/${unitId}/preview?v=${previewKey}`}
          title={`Preview of ${unitId}`}
          className="h-[calc(100vh-3.5rem)] w-full bg-ink"
        />
      </div>
    </div>
  );
}

const inputClass =
  "w-full rounded-lg border border-ink-line bg-ink-inset px-3 py-2 font-sans text-sm text-paper placeholder:text-paper-faint";

function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block font-mono text-[0.68rem] uppercase tracking-[0.12em] text-paper-faint">
        {label}
      </span>
      {children}
    </label>
  );
}

/** One word that changes in place. No toasts. */
function SaveIndicator({ state }: { state: SaveState }) {
  const map: Record<SaveState, { text: string; className: string }> = {
    saved: { text: "saved", className: "text-paper-faint" },
    unsaved: { text: "unsaved", className: "text-ember" },
    saving: { text: "saving", className: "text-blade-dim animate-pulse-dot" },
    failed: { text: "save failed", className: "text-sakura" },
  };
  const s = map[state];
  return <span className={`font-mono text-xs ${s.className}`}>{s.text}</span>;
}
