"use client";

/**
 * "Open in Lab Console" on a lab's page. The console is served by the lab agent
 * on the learner's own machine (lab-agent/README.md), so this is a plain link to
 * it, and only works while the agent runs. The console never starts a lab
 * because of the link; the learner does that there.
 */
import posthog from "posthog-js";
import { CopyButton } from "@/components/CopyButton";

const AGENT_URL = "http://127.0.0.1:7690";
const START_AGENT = `docker run --rm --name lab-agent --privileged --network host --pid host \\
  -v /var/run/docker.sock:/var/run/docker.sock \\
  -v /var/run/netns:/var/run/netns \\
  -v "$PWD":"$PWD" -w "$PWD" \\
  networkninja/lab-agent`;

export function LabConsoleLink({ unitId }: { unitId: string }) {
  return (
    <div className="mt-4 rounded-xl border border-ink-line bg-ink-raised/50 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <div className="font-display font-semibold text-paper">Lab Console</div>
          <p className="text-sm text-paper-muted">
            Start this lab, use its terminals and check your work in the browser. It all runs on your machine.
          </p>
        </div>
        <a
          href={`${AGENT_URL}/?unit=${encodeURIComponent(unitId)}`}
          target="_blank"
          rel="noopener"
          onClick={() => posthog.capture("lab_console_opened", { unit_id: unitId })}
          className="inline-flex items-center rounded-xl border border-blade/40 bg-blade/15 px-4 py-2.5 text-sm font-medium text-blade transition-all hover:border-blade/70 hover:bg-blade/20"
        >
          Open in Lab Console
        </a>
      </div>
      <details className="mt-3 text-sm text-paper-muted">
        <summary className="cursor-pointer hover:text-paper">The page does not open?</summary>
        <p className="mt-2">
          The console needs its agent. Start it in the folder where you keep your labs, on the Linux machine or VM
          that runs Docker, and open the URL it prints once. Then use the button above.
        </p>
        <div className="mt-2 flex items-start gap-2 rounded-lg border border-ink-line bg-ink-inset p-1.5 pl-3">
          <pre className="min-w-0 flex-1 overflow-x-auto py-1.5 font-mono text-[0.78rem] text-paper">{START_AGENT}</pre>
          <CopyButton text={START_AGENT} />
        </div>
      </details>
    </div>
  );
}
