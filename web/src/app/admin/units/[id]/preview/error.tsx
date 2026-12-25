"use client";

/**
 * The preview pane's error boundary.
 *
 * A compile error in the draft (a malformed diagram prop, an unterminated
 * expression) throws while rendering MDX. Without this the iframe shows a raw
 * crash. Here it becomes a readable, on-brand report of what broke, which is
 * exactly the feedback the editor exists to give.
 */
import { useEffect } from "react";

export default function PreviewError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Surfaced in the dev console too, where the full stack is readable.
    console.error("[admin preview]", error);
  }, [error]);

  return (
    <div className="px-5 py-6">
      <div className="rounded-xl border border-sakura/30 bg-sakura/10 px-4 py-4">
        <h2 className="font-display text-base font-semibold text-paper">
          This draft does not compile
        </h2>
        <p className="mt-1 text-sm text-paper-muted">
          The MDX threw while rendering, so the page cannot be shown. Fix the source on
          the left; the preview returns as soon as it compiles.
        </p>
        <div className="overflow-x-auto rounded-lg border border-ink-line bg-ink-inset px-4 py-3 font-mono text-[0.8rem] leading-relaxed text-paper-muted whitespace-pre-wrap mt-3 break-words">{error.message}</div>
        <button
          type="button"
          onClick={reset}
          className="mt-4 rounded-lg border border-ink-line px-3 py-1.5 font-mono text-xs text-paper-muted transition-colors hover:border-blade/40 hover:text-blade"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
