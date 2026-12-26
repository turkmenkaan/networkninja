import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import type { TermClosed } from "../../../../lab-agent/protocol/protocol";
import type { LabConnection, TerminalChannel } from "./connection";

/** The site's palette (tailwind.config.ts) as terminal colours. */
const THEME: ITheme = {
  background: "#070809",
  foreground: "#e8e6df",
  cursor: "#4fe0c4",
  cursorAccent: "#070809",
  selectionBackground: "#4fe0c455",
  scrollbarSliderBackground: "#2a323f",
  scrollbarSliderHoverBackground: "#313a48",
  scrollbarSliderActiveBackground: "#313a48",
  black: "#1d232e",
  red: "#ff7a8a",
  green: "#4fe0c4",
  yellow: "#e9b872",
  blue: "#9ad6ff",
  magenta: "#ff9ca8",
  cyan: "#7fe9d6",
  white: "#d7e2dd",
  brightBlack: "#7f8998",
  brightRed: "#ff9ca8",
  brightGreen: "#7fe9d6",
  brightYellow: "#f3cf98",
  brightBlue: "#bfe5ff",
  brightMagenta: "#ffbdc6",
  brightCyan: "#a8f2e4",
  brightWhite: "#ffffff",
};

type View =
  | { kind: "opening" }
  | { kind: "open"; writable: boolean }
  | ({ kind: "closed" } & Pick<TermClosed, "reason" | "message">);

/**
 * One node's terminal. Stays mounted while its tab is hidden, so scrollback
 * and full-screen programs are untouched when the learner comes back.
 */
export function TerminalPane({
  connection,
  lab,
  node,
  visible,
  nodeRunning,
}: {
  connection: LabConnection;
  lab: string;
  node: string;
  visible: boolean;
  nodeRunning: boolean;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const channel = useRef<TerminalChannel | null>(null);
  const [view, setView] = useState<View>({ kind: "opening" });

  useEffect(() => {
    const element = holder.current!;
    const fontFamily = getComputedStyle(element).fontFamily;
    let cleanup: (() => void) | undefined;
    let disposed = false;

    function open() {
      if (disposed) return;
      const term = new Terminal({
        fontFamily,
        fontSize: 13,
        lineHeight: 1.25,
        cursorBlink: !matchMedia("(prefers-reduced-motion: reduce)").matches,
        scrollback: 10_000,
        minimumContrastRatio: 4.5,
        theme: THEME,
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(element);
      fit.fit();

      let writable = false;
      let replaying = 0;
      // Set once this terminal has shown output, so that a new session after
      // a reconnect continues below it instead of in the middle of a line.
      let used = false;
      let fresh = true;

      const ch = connection.openTerminal(lab, node, {
        size: () => {
          fresh = true;
          fit.fit();
          return { cols: term.cols, rows: term.rows };
        },
        onStatus: (status) => {
          const promoted = status.writable && !writable;
          writable = status.writable;
          term.options.disableStdin = !writable;
          if (!writable) term.resize(status.cols, status.rows);
          else if (promoted) {
            fit.fit();
            ch.resize(term);
          }
          setView({ kind: "open", writable });
        },
        onData: (data, replay) => {
          if (replay) {
            // While it renders old output, the terminal must not answer the
            // questions in it.
            replaying++;
            term.write("\x1bc"); // full reset, in order with other output
            term.write(data, () => replaying--);
          } else {
            if (fresh && used) {
              // Leave a full-screen program's screen, if there is one (this
              // also moves the cursor), then undo its modes and start a line.
              const leave = term.buffer.active.type === "alternate" ? "\x1b[?1049l" : "";
              term.write(`${leave}\x1b[!p\r\n`);
            }
            term.write(data);
          }
          fresh = false;
          used = true;
        },
        onClosed: (why) => {
          writable = false;
          term.options.disableStdin = true;
          setView({ kind: "closed", ...why });
        },
      });

      term.onData((data) => {
        if (!replaying) ch.write(data);
      });
      term.onResize((size) => ch.resize(size));
      // A read-only terminal has the other window's size, which may not fit.
      term.onCursorMove(() => {
        if (writable) return;
        const scroller = element.parentElement!;
        const row = term.element!.clientHeight / term.rows;
        const bottom = (term.buffer.active.cursorY + 1) * row + 16;
        if (bottom > scroller.scrollTop + scroller.clientHeight || bottom - row < scroller.scrollTop) {
          scroller.scrollTop = bottom - scroller.clientHeight;
        }
      });
      term.attachCustomKeyEventHandler((event) => {
        // Cmd+C and Cmd+V work by themselves. Elsewhere Ctrl+C must stay an
        // interrupt unless there is something to copy, as in Windows Terminal.
        const copy = event.ctrlKey && !event.metaKey && !event.altKey && event.code === "KeyC";
        if (!copy || (!event.shiftKey && !term.hasSelection())) return true;
        if (event.type === "keydown") {
          event.preventDefault();
          if (term.hasSelection()) void navigator.clipboard.writeText(term.getSelection());
          term.clearSelection();
        }
        return false;
      });

      const observer = new ResizeObserver(() => {
        if (writable) fit.fit();
      });
      observer.observe(element);

      terminal.current = term;
      channel.current = ch;
      cleanup = () => {
        observer.disconnect();
        ch.close();
        term.dispose();
        terminal.current = null;
        channel.current = null;
      };
      if (getComputedStyle(element).visibility === "visible") term.focus();
    }

    // The terminal measures its font once, so the font has to be there.
    document.fonts.load(`13px ${fontFamily}`).then(open, open);
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [connection, lab, node]);

  useEffect(() => {
    if (visible) terminal.current?.focus();
  }, [visible]);

  function takeOver() {
    channel.current?.takeOver();
    terminal.current?.focus();
  }

  function reopen() {
    setView({ kind: "opening" });
    channel.current?.reopen();
    terminal.current?.focus();
  }

  return (
    <div className={`absolute inset-0 flex flex-col ${visible ? "" : "invisible"}`}>
      {view.kind === "open" && !view.writable ? (
        <Notice>
          <span>Read-only: another window has the keyboard for {node}.</span>
          <NoticeButton onClick={takeOver}>Type here instead</NoticeButton>
        </Notice>
      ) : null}
      {view.kind === "closed" ? (
        <Notice>
          <span>{closedText(node, view)}</span>
          <NoticeButton onClick={reopen} disabled={!nodeRunning}>
            {nodeRunning ? "Open a new terminal" : `Waiting for ${node} to start`}
          </NoticeButton>
        </Notice>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto py-2 pl-3">
        <div ref={holder} className="h-full font-mono" />
      </div>
    </div>
  );
}

function closedText(node: string, why: Pick<TermClosed, "reason" | "message">): string {
  switch (why.reason) {
    case "exited":
      return "The terminal has ended.";
    case "node-stopped":
      return `${node} stopped. Its last output is below.`;
    default:
      return `The terminal could not be opened: ${why.message}`;
  }
}

function NoticeButton(props: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      {...props}
      className="rounded-lg border border-blade/50 bg-blade/10 px-3 py-1 font-medium text-blade transition-colors hover:bg-blade/20 disabled:cursor-not-allowed disabled:border-ink-line disabled:bg-transparent disabled:text-paper-faint"
    />
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink-line bg-ember-deep px-4 py-2 text-sm text-ember"
    >
      {children}
    </div>
  );
}
