/** Starting and stopping a lab, and what containerlab says meanwhile. */
import { useEffect, useRef, useState } from "react";
import type { LabOperation, Unit } from "../../../../lab-agent/protocol/protocol";
import type { LabConnection } from "./connection";

const primary =
  "rounded-lg bg-blade px-4 py-2 text-sm font-semibold text-ink hover:bg-blade/85 disabled:cursor-not-allowed disabled:bg-ink-line disabled:text-paper-faint";
const secondary =
  "rounded-lg border border-ink-line px-3 py-1.5 text-sm text-paper hover:border-blade-dim hover:bg-ink-glow disabled:cursor-not-allowed disabled:text-paper-faint";

/** Runs a request and keeps its error for display. */
function useRequest() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(request: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await request();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { error, busy, send };
}

/** Shown in place of the topology while the lab is not running. */
export function StartLab({
  connection,
  lab,
  unit,
  operation,
  hasTabs,
}: {
  connection: LabConnection;
  lab: string;
  unit: Unit | null;
  operation?: LabOperation;
  hasTabs: boolean;
}) {
  const { error, busy, send } = useRequest();
  if (operation?.state === "running") {
    return (
      <Centered title={operation.action === "deploy" ? `Starting ${lab}` : `Stopping ${lab}`}>
        {operation.action === "deploy" ? <p>The first start downloads images, which can take a few minutes.</p> : null}
        <Output text={operation.output} />
      </Centered>
    );
  }
  const failed = operation?.state === "failed" && operation.action === "deploy";
  const start = (fresh: boolean) => void send(() => connection.deploy({ unit: lab, fresh }));
  return (
    <Centered title={failed ? `${lab} did not start` : `${lab} is not running`}>
      {failed ? <Output text={operation.output} /> : null}
      {hasTabs ? <p>Its terminals keep their last output until you close them.</p> : null}
      {unit?.deployError ? (
        <p className="text-ember">It cannot be started from here: {unit.deployError}.</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <button type="button" className={primary} disabled={busy || !unit} onClick={() => start(false)}>
            {failed ? "Try again" : "Start lab"}
          </button>
          {unit?.saved ? (
            <button type="button" className={secondary} disabled={busy} onClick={() => start(true)}>
              Start with fresh files
            </button>
          ) : null}
        </div>
      )}
      {unit?.saved && !unit.deployError ? (
        <p className="mt-3">
          Start uses the lab files on this machine, with your changes. Fresh files are downloaded again, and yours move
          to a folder beside them.
        </p>
      ) : null}
      {error ? <p role="alert" className="mt-3 text-sakura">{error}</p> : null}
    </Centered>
  );
}

/** Progress or failure while some of the lab's nodes exist. */
export function OperationNotice({ connection, operation }: { connection: LabConnection; operation?: LabOperation }) {
  const { error, busy, send } = useRequest();
  if (!operation || operation.state === "succeeded") return null;
  const { lab, action, state, output } = operation;
  const deploy = action === "deploy";
  const failed = state === "failed";
  const retry = () => (deploy ? connection.deploy({ unit: lab, fresh: false }) : connection.destroy(lab));
  return (
    <div
      role={failed ? "alert" : "status"}
      className={`border-b border-ink-line px-4 py-2 text-sm ${failed ? "bg-sakura-deep text-sakura" : "bg-blade-deep text-paper"}`}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>
          {failed
            ? `${lab} did not ${deploy ? "start completely" : "stop"}.`
            : `${deploy ? "Starting" : "Stopping"} ${lab}.`}
        </span>
        {failed ? (
          <button type="button" className={secondary} disabled={busy} onClick={() => void send(retry)}>
            Try again
          </button>
        ) : null}
        {error ? <span>{error}</span> : null}
      </div>
      <details className="mt-1">
        <summary className="cursor-pointer">Details</summary>
        <Output text={output} />
      </details>
    </div>
  );
}

/** Asks once more in place, because stopping loses what is not saved. */
export function StopButton({
  connection,
  lab,
  disabled,
}: {
  connection: LabConnection;
  lab: string;
  disabled: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const { error, busy, send } = useRequest();
  if (!asking) {
    return (
      <>
        {error ? <span role="alert" className="text-sm text-sakura">{error}</span> : null}
        <button type="button" className={secondary} disabled={disabled} onClick={() => setAsking(true)}>
          Stop lab
        </button>
      </>
    );
  }
  return (
    <div role="group" aria-label={`Stop ${lab}`} className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-paper-muted">Changes you did not save on the nodes are lost.</span>
      <button
        type="button"
        autoFocus
        className="rounded-lg bg-sakura px-3 py-1.5 font-semibold text-ink hover:bg-sakura/85"
        disabled={busy}
        onClick={() => void send(() => connection.destroy(lab)).then(() => setAsking(false))}
      >
        Stop lab
      </button>
      <button type="button" className={secondary} onClick={() => setAsking(false)}>
        Cancel
      </button>
    </div>
  );
}

function Centered({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center p-6 text-center text-sm text-paper-muted">
        <h2 className="mb-1 text-base font-semibold text-paper">{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Follows its last line. */
function Output({ text }: { text: string }) {
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  if (!text) return null;
  return (
    <pre
      ref={box}
      tabIndex={0}
      aria-label="Output of containerlab"
      className="my-3 max-h-40 w-full overflow-auto whitespace-pre-wrap rounded-lg bg-ink-inset p-3 text-left font-mono text-xs text-paper-muted [overflow-wrap:anywhere]"
    >
      {text}
    </pre>
  );
}
