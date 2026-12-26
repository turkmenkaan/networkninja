"use client";

/**
 * The landing page's lab bench: cut the link between two routers and read what
 * r1 reports. Nothing here is live. Every value was recorded from the
 * `bgp-observe-a-session` lab on FRR 8.4.1, by setting r2's eth1 down and up
 * again; only columns were removed so the tables fit. If that lab's addressing
 * changes, re-record these values rather than editing them by hand.
 */
import { useEffect, useRef, useState } from "react";

type LinkState = "up" | "down" | "restored";

interface Recording {
  uptime: string;
  /** State/PfxRcd: a prefix count when the session is up, else the FSM state. */
  state: string;
  hasRoute: boolean;
  title: string;
  reading: string;
}

const RECORDINGS: Record<LinkState, Recording> = {
  up: {
    uptime: "00:00:47",
    state: "1",
    hasRoute: true,
    title: "The session is up.",
    reading:
      "The 1 under State/PfxRcd counts the routes r1 has learned from r2. That route is 2.2.2.2/32, listed in the table below it.",
  },
  down: {
    uptime: "00:00:01",
    state: "Active",
    hasRoute: false,
    title: "“Active” means the session is down.",
    reading:
      "r1 is trying to reconnect to r2. It has also removed 2.2.2.2/32, because r2 was its only way there.",
  },
  restored: {
    uptime: "00:00:02",
    state: "1",
    hasRoute: true,
    title: "The session is back.",
    reading:
      "r1 and r2 opened a new session, so the uptime started again. r2 then sent its route, and r1 put it back in the table.",
  },
};

/** How long the terminal lags the cable, so cause visibly precedes effect. */
const REACTION_MS = 450;

export function LinkCutBench() {
  const [link, setLink] = useState<LinkState>("up");
  const [reported, setReported] = useState<LinkState>("up");
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => clearTimeout(timer.current), []);

  const cut = link === "down";
  const rec = RECORDINGS[reported];
  const healthy = reported !== "down";

  function toggle() {
    const next: LinkState = cut ? "restored" : "down";
    setLink(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setReported(next), REACTION_MS);
  }

  return (
    <figure className="overflow-hidden rounded-2xl border border-ink-line bg-ink-raised shadow-panel lg:grid lg:grid-cols-[1.15fr_1fr]">
      {/* ── the two routers ── */}
      <div className="flex flex-col justify-center px-5 py-9 sm:px-10 sm:py-12">
        <div className="grid grid-cols-[auto_1fr_auto] items-start gap-y-7">
          <RouterNode name="r1" asn="AS 65001" address="1.1.1.1/32" />

          <div className="relative h-[4.25rem] sm:h-[5.5rem]" aria-hidden>
            <span
              className={`absolute inset-x-0 top-0 text-center font-mono text-xs text-ember transition-[opacity,transform] duration-500 ease-out ${
                cut ? "translate-y-3 opacity-0" : "opacity-100"
              }`}
            >
              2.2.2.2/32
            </span>
            <Cable side="left" cut={cut} />
            <Cable side="right" cut={cut} />
          </div>

          <RouterNode name="r2" asn="AS 65002" address="2.2.2.2/32" />

          <div className="col-span-3 flex justify-center">
            <button
              type="button"
              onClick={toggle}
              className={`min-h-11 w-full rounded-xl border px-6 py-2.5 font-medium transition-colors sm:w-56 ${
                cut
                  ? "border-blade/50 bg-blade/10 text-blade hover:bg-blade/20"
                  : "border-sakura/50 bg-sakura/10 text-sakura hover:bg-sakura/20"
              }`}
            >
              {cut ? "Reconnect the link" : "Cut the link"}
            </button>
          </div>
        </div>
      </div>

      {/* ── what r1 reports ── */}
      <div className="flex flex-col border-t border-ink-line bg-ink-inset lg:border-l lg:border-t-0">
        <div className="overflow-x-auto px-4 pb-5 pt-6 font-mono text-[0.69rem] leading-[1.7] text-paper-muted min-[400px]:text-[0.75rem] sm:px-6 sm:text-[0.8rem]">
          <div className="whitespace-pre">
            <Prompt>show ip bgp summary</Prompt>
            <div>{"Neighbor     AS     Up/Down   State/PfxRcd"}</div>
            <div className="text-paper">
              {`10.0.12.2    65002  ${rec.uptime}  `}
              <span className={healthy ? "text-blade" : "text-sakura"}>
                {rec.state.padStart(12)}
              </span>
            </div>
            <div className="h-5" />
            <Prompt>show ip bgp</Prompt>
            <div>{"   Network       Next Hop      Path"}</div>
            <div className="text-paper">
              {"*> 1.1.1.1/32    0.0.0.0       i"}
            </div>
            {/* Keeps its height when the route is gone so nothing below jumps. */}
            <div className="min-h-[1.7em] text-ember">
              {rec.hasRoute ? "*> 2.2.2.2/32    10.0.12.2     65002 i" : null}
            </div>
          </div>
        </div>

        <div
          aria-live="polite"
          className="min-h-[8.5rem] border-t border-ink-line px-4 py-5 sm:min-h-[7.5rem] sm:px-6"
        >
          <p className={`font-semibold ${healthy ? "text-paper" : "text-sakura"}`}>
            {rec.title}
          </p>
          <p className="mt-1.5 text-[0.95rem] leading-relaxed text-paper-muted">
            {rec.reading}
          </p>
        </div>
      </div>

      <figcaption className="border-t border-ink-line px-4 py-3 text-sm text-paper-muted sm:px-6 lg:col-span-2">
        Recorded from this lab running FRR 8.4.1, with some columns removed to
        fit. Run the lab to do it on live routers.
      </figcaption>
    </figure>
  );
}

function Prompt({ children }: { children: string }) {
  return (
    <div>
      <span className="text-blade-dim">r1#</span>{" "}
      <span className="text-paper">{children}</span>
    </div>
  );
}

/** Half of the link. Cutting it pulls each half back towards its router. */
function Cable({ side, cut }: { side: "left" | "right"; cut: boolean }) {
  const left = side === "left";
  const pose = cut
    ? left
      ? "rotate(9deg) scaleX(0.72)"
      : "rotate(-9deg) scaleX(0.72)"
    : "none";
  return (
    <span
      className={`absolute top-1/2 h-[3px] w-1/2 transition-[transform,background-color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        left ? "left-0 origin-left" : "right-0 origin-right"
      } ${cut ? "bg-sakura" : "bg-blade"}`}
      style={{ transform: pose }}
    />
  );
}

function RouterNode({
  name,
  asn,
  address,
}: {
  name: string;
  asn: string;
  address: string;
}) {
  return (
    <div className="text-center">
      <svg
        viewBox="0 0 104 88"
        className="mx-auto h-[4.25rem] w-auto sm:h-[5.5rem]"
        aria-hidden
      >
        <path
          d="M2 26v36c0 11 22 20 50 20s50-9 50-20V26"
          className="fill-ink-glow stroke-blade-dim"
          strokeWidth="2"
        />
        <ellipse
          cx="52"
          cy="26"
          rx="50"
          ry="20"
          className="fill-ink-raised stroke-blade-dim"
          strokeWidth="2"
        />
        <g
          className="fill-none stroke-blade"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M34 20h34m-7-6 7 6-7 6" />
          <path d="M70 33H36m7-6-7 6 7 6" />
        </g>
      </svg>
      <div className="mt-3 font-display text-lg font-bold text-paper">{name}</div>
      <div className="font-mono text-xs leading-relaxed text-paper-muted">
        {asn}
        <br />
        {address}
      </div>
    </div>
  );
}
