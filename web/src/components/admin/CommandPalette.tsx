"use client";

/**
 * Cmd-K to jump to any unit by id or title.
 *
 * The list is small enough (about 50 units) to filter in memory, so there is no
 * request and no debounce: the results move as fast as you type. Ids are shown
 * because the id is what you actually remember and type.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

export interface PaletteUnit {
  id: string;
  title: string;
  status: string;
}

export function CommandPalette({ units }: { units: PaletteUnit[] }) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = q
      ? units.filter(
          (u) => u.id.includes(q) || u.title.toLowerCase().includes(q),
        )
      : units;
    return matched.slice(0, 40);
  }, [query, units]);

  // Open with Cmd-K / Ctrl-K from anywhere in the panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
        setQuery("");
        setCursor(0);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    // j/k move only when they are not being typed into the query.
    const isNav =
      e.key === "ArrowDown" ||
      e.key === "ArrowUp" ||
      ((e.ctrlKey || e.altKey) && (e.key === "j" || e.key === "k"));
    if (!isNav) {
      if (e.key === "Enter" && results[cursor]) {
        e.preventDefault();
        setOpen(false);
        router.push(`/admin/units/${results[cursor].id}`);
      }
      return;
    }
    e.preventDefault();
    const down = e.key === "ArrowDown" || e.key === "j";
    setCursor((c) => {
      const next = down ? c + 1 : c - 1;
      if (next < 0) return results.length - 1;
      if (next >= results.length) return 0;
      return next;
    });
  }

  if (!mounted) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-lg border border-ink-line px-3 py-1.5 font-mono text-xs text-paper-faint transition-colors hover:border-blade/40 hover:text-blade"
      >
        Jump to unit
        <kbd className="rounded border border-ink-line px-1.5 text-[0.68rem]">Cmd K</kbd>
      </button>

      {open
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Jump to unit"
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-[100] flex items-start justify-center bg-ink/85 p-4 pt-[12vh] backdrop-blur-sm"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                onKeyDown={onKeyDown}
                className="w-full max-w-prose overflow-hidden rounded-2xl border border-ink-line bg-ink-raised/95 shadow-panel"
              >
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setCursor(0);
                  }}
                  placeholder="Unit id or title"
                  aria-label="Unit id or title"
                  className="w-full border-b border-ink-line bg-transparent px-5 py-4 font-mono text-sm text-paper placeholder:text-paper-faint focus:outline-none"
                />
                <ul className="max-h-[50vh] overflow-auto py-2">
                  {results.length === 0 && (
                    <li className="px-5 py-3 font-mono text-xs text-paper-faint">
                      Nothing matches {query}
                    </li>
                  )}
                  {results.map((u, i) => (
                    <li key={u.id}>
                      <button
                        type="button"
                        onMouseEnter={() => setCursor(i)}
                        onClick={() => {
                          setOpen(false);
                          router.push(`/admin/units/${u.id}`);
                        }}
                        className={`flex w-full items-center justify-between gap-4 px-5 py-2.5 text-left transition-colors ${
                          i === cursor ? "bg-ink-glow" : ""
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-sans text-sm text-paper">
                            {u.title}
                          </span>
                          <span className="block truncate font-mono text-xs text-paper-faint">
                            {u.id}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-[0.68rem] uppercase tracking-[0.12em] text-paper-faint">
                          {u.status}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="border-t border-ink-line px-5 py-2 font-mono text-[0.68rem] text-paper-faint">
                  arrows or ctrl-j / ctrl-k to move, enter to open, esc to close
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
