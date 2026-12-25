"use client";

/**
 * Marking a unit verified: a database write, with the evidence required.
 *
 * Verified is the one status that makes a claim about the world (a human ran
 * it end to end), so it is the one that needs a record: a verdict (pass, or
 * partial when some objectives could not be observed) and a note saying what
 * was actually run. Both go into public.unit_status_events, which replaces the
 * docs/verification/<unit>.md reports the old file-based flow generated.
 *
 * Like every status change it reaches readers on the next deploy; the result
 * screen says whether one was started.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { rebuildMessage, type RebuildOutcome } from "@/lib/admin/rebuild-copy";
import { CheckIcon, CloseIcon } from "@/components/ui";

export function VerifySheet({
  unitId,
  unitTitle,
  disabled,
  disabledReason,
}: {
  unitId: string;
  unitTitle: string;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<"pass" | "partial">("pass");
  const [rebuild, setRebuild] = useState<RebuildOutcome | null>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const returnFocusRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  // Escape to close, body scroll lock, and a light focus trap (mirrors
  // ReportIssue.tsx, plus Tab cycling because this dialog records a claim).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) close();
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'button, textarea, [href], input, select, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    noteRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, busy]);

  function close() {
    setOpen(false);
    setError(null);
    returnFocusRef.current?.focus();
  }

  async function submit() {
    if (!note.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/units/${unitId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", verdict, note }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setRebuild(data.rebuild as RebuildOutcome);
        router.refresh();
        return;
      }
      setError(data.error ?? `Verify failed (${res.status}).`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const succeeded = rebuild != null && !error;

  return (
    <>
      <button
        ref={returnFocusRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        title={disabled ? disabledReason : undefined}
        className="inline-flex items-center gap-2 rounded-lg border border-blade/30 bg-blade/10 px-3.5 py-2 font-mono text-xs uppercase tracking-[0.12em] text-blade transition-colors hover:bg-blade/20 disabled:cursor-not-allowed disabled:border-ink-line disabled:bg-transparent disabled:text-paper-faint"
      >
        <CheckIcon className="h-3.5 w-3.5" />
        Mark verified
      </button>
      {disabled && disabledReason && (
        <span className="ml-3 font-mono text-xs text-paper-faint">{disabledReason}</span>
      )}

      {open && mounted
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Mark ${unitId} verified`}
              onClick={() => !busy && close()}
              className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/85 p-4 backdrop-blur-sm sm:p-8"
            >
              <div
                ref={dialogRef}
                onClick={(e) => e.stopPropagation()}
                className="relative max-h-[88vh] w-full max-w-prose overflow-auto rounded-2xl border border-ink-line bg-ink-raised p-6 shadow-panel sm:p-8"
              >
                <button
                  type="button"
                  onClick={close}
                  aria-label="Close"
                  className="absolute right-4 top-4 text-paper-faint transition-colors hover:text-paper"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>

                {succeeded ? (
                  <div className="animate-fade-up">
                    <h2 className="font-display text-2xl font-bold text-blade">Verified</h2>
                    <p className="mt-2 text-sm text-paper-muted">
                      {unitTitle} is marked verified ({verdict}), and the run is on record.
                    </p>
                    <p role="status" className="mt-3 text-sm text-paper-muted">
                      {rebuildMessage(rebuild!)}
                    </p>
                    <button
                      type="button"
                      onClick={close}
                      className="mt-6 rounded-lg border border-ink-line px-4 py-2 font-mono text-xs text-paper-muted transition-colors hover:border-blade/40 hover:text-blade"
                    >
                      Done
                    </button>
                  </div>
                ) : (
                  <>
                    <h2 className="font-display text-2xl font-bold text-paper">
                      Mark verified
                    </h2>
                    <p className="mt-1 font-mono text-xs text-paper-faint">{unitId}</p>

                    <fieldset className="mt-6">
                      <legend className="mb-1.5 font-mono text-[0.68rem] uppercase tracking-[0.12em] text-paper-faint">
                        Verdict
                      </legend>
                      <div className="flex gap-4 text-sm text-paper">
                        {(["pass", "partial"] as const).map((v) => (
                          <label key={v} className="inline-flex items-center gap-2">
                            <input
                              type="radio"
                              name="verdict"
                              value={v}
                              checked={verdict === v}
                              onChange={() => setVerdict(v)}
                            />
                            {v === "pass" ? "Pass: every objective observed" : "Partial: some not observed"}
                          </label>
                        ))}
                      </div>
                    </fieldset>

                    <label className="mt-6 block">
                      <span className="mb-1.5 block font-mono text-[0.68rem] uppercase tracking-[0.12em] text-paper-faint">
                        What did you run?
                      </span>
                      <textarea
                        ref={noteRef}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        rows={3}
                        placeholder="containerlab deploy on Ubuntu 24.04, all 7 objectives observed passing, torn down"
                        className="w-full rounded-lg border border-ink-line bg-ink-inset px-3 py-2 font-sans text-sm text-paper placeholder:text-paper-faint"
                      />
                    </label>
                    <p className="mt-2 text-xs text-paper-faint">
                      A note is required: no recorded run, no verified. It is stored in
                      the unit&apos;s status history.
                    </p>

                    {error && (
                      <p role="alert" className="mt-4 text-sm text-sakura">
                        {error}
                      </p>
                    )}

                    <div className="mt-6 flex items-center justify-end gap-3">
                      <button
                        type="button"
                        onClick={close}
                        disabled={busy}
                        className="rounded-lg border border-ink-line px-4 py-2 font-mono text-xs text-paper-muted transition-colors hover:text-paper"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void submit()}
                        disabled={!note.trim() || busy}
                        className="rounded-lg border border-blade/40 bg-blade/15 px-4 py-2 font-mono text-xs uppercase tracking-[0.12em] text-blade transition-colors hover:bg-blade/25 disabled:cursor-not-allowed disabled:border-ink-line disabled:bg-transparent disabled:text-paper-faint"
                      >
                        {busy ? "Saving" : "Mark verified"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
