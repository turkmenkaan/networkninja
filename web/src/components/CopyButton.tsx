"use client";

/** Icon button that copies `text`, then confirms (or reports failure) briefly. */
import { useEffect, useRef, useState } from "react";
import { CheckIcon, CloseIcon } from "@/components/ui";

type CopyState = "idle" | "copied" | "failed";

const MESSAGE: Record<CopyState, string> = {
  idle: "",
  copied: "Copied",
  failed: "Couldn't copy. Select the text instead.",
};

export function CopyButton({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    let next: CopyState = "copied";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      next = "failed";
    }
    setState(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  }

  const tone =
    state === "copied"
      ? "border-blade/50 text-blade"
      : state === "failed"
        ? "border-sakura/50 text-sakura"
        : "border-ink-line text-paper-muted hover:border-blade/50 hover:text-blade";

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={text.includes("\n") ? "Copy commands" : "Copy command"}
      title={MESSAGE[state] || "Copy"}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-ink-raised transition-colors ${tone} ${className}`}
    >
      {state === "copied" ? (
        <CheckIcon className="h-3.5 w-3.5" />
      ) : state === "failed" ? (
        <CloseIcon className="h-3.5 w-3.5" />
      ) : (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
          <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
            <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
          </g>
        </svg>
      )}
      <span role="status" className="sr-only">
        {MESSAGE[state]}
      </span>
    </button>
  );
}
