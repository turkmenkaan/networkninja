/**
 * Client of the lab agent protocol (lab-agent/protocol/protocol.schema.json):
 * one WebSocket, any number of terminal channels, reconnecting by itself.
 * No React, so it can be tested and reused behind the Tier 2 proxy.
 */
import type {
  AgentMessage,
  ClientMessage,
  DeployRequest,
  ExecResult,
  Lab,
  LabOperation,
  TermClosed,
  Unit,
} from "../../../../lab-agent/protocol/protocol";

import type { Objective } from "../../lib/content/types";

export interface Size {
  cols: number;
  rows: number;
}

/**
 * connecting: first attempt. open: in touch. lost: retrying.
 * unauthorized: the agent answers but wants its current token; still retrying,
 * because opening the new URL in any window fixes this one too.
 */
export type Phase = "connecting" | "open" | "lost" | "unauthorized";

export interface ConnectionState {
  phase: Phase;
  /** null until the agent has sent the first list. */
  labs: Lab[] | null;
  /** The latest start or stop of each lab. */
  operations: Record<string, LabOperation>;
}

export interface TerminalHandler {
  /** Size to open with. Called again after a reconnect. */
  size(): Size;
  onStatus(status: { writable: boolean } & Size): void;
  /** `replay` output replaces everything shown so far. */
  onData(data: Uint8Array, replay: boolean): void;
  onClosed(why: Pick<TermClosed, "reason" | "message">): void;
}

const MAX_CHUNK = 32 * 1024; // a large paste is sent in pieces
const RETRY_MS = [500, 1000, 2000, 5000];

const defaults = {
  socket: (url: string): WebSocket => new WebSocket(url),
  /** HTTP status of a plain request, or 0 if the agent does not answer. */
  probe: (url: string): Promise<number> => fetch(url).then((r) => r.status, () => 0),
  delay: RETRY_MS,
  fetch: (url: string, init?: RequestInit): Promise<Response> => fetch(url, init),
};

export class LabConnection {
  private state: ConnectionState = { phase: "connecting", labs: null, operations: {} };
  private listeners = new Set<() => void>();
  private terminals = new Set<TerminalChannel>();
  private ws: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private nextChannel = 1;
  private stopped = true;
  private readonly agentUrl: string;
  private readonly env: typeof defaults;

  constructor(agentUrl: string, env = defaults) {
    this.agentUrl = agentUrl;
    this.env = env;
  }

  start() {
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
  }

  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Opens a terminal now, or as soon as the agent can be reached. */
  openTerminal(lab: string, node: string, handler: TerminalHandler): TerminalChannel {
    const terminal = new TerminalChannel(this, lab, node, handler);
    this.terminals.add(terminal);
    this.attach(terminal);
    return terminal;
  }

  /** What the agent knows about a lab unit of the website. */
  unit = (id: string) => this.request<Unit>("GET", `/units/${encodeURIComponent(id)}`);

  /** Resolves once the agent has begun. The operation in the state says the rest. */
  deploy = (request: DeployRequest) => this.request<void>("POST", "/labs", request);
  destroy = (lab: string) => this.request<void>("DELETE", `/labs/${encodeURIComponent(lab)}`);

  /** The lab's objectives; empty if it has none. */
  objectives = async (lab: string) =>
    (await this.request<{ objectives: Objective[] }>("GET", `/labs/${encodeURIComponent(lab)}/tasks`)).objectives;

  exec = (lab: string, node: string, command: string) =>
    this.request<ExecResult>("POST", `/labs/${encodeURIComponent(lab)}/nodes/${encodeURIComponent(node)}/exec`, {
      command,
    });

  /** Rejects with a message for people. */
  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.env.fetch(this.agentUrl + path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new Error("The lab agent does not answer.");
    }
    const text = await response.text();
    if (!response.ok) throw new Error(text.trim() || `The lab agent answered ${response.status}.`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /** @internal */
  attach(terminal: TerminalChannel) {
    if (this.state.phase !== "open") return;
    terminal.id = this.nextChannel++;
    const { cols, rows } = terminal.handler.size();
    this.send({ type: "term.open", channel: terminal.id, lab: terminal.lab, node: terminal.node, cols, rows });
  }

  /** @internal */
  forget(terminal: TerminalChannel) {
    this.terminals.delete(terminal);
  }

  /** @internal */
  send(message: ClientMessage) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(message));
  }

  private set(change: Partial<ConnectionState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  private connect() {
    const ws = this.env.socket(`${this.agentUrl.replace(/^http/, "ws")}/ws`);
    this.ws = ws;
    ws.onmessage = (event) => {
      if (this.ws === ws) this.receive(JSON.parse(event.data as string) as AgentMessage);
    };
    ws.onclose = () => {
      if (this.ws !== ws || this.stopped) return;
      this.ws = null;
      void this.retry();
    };
  }

  private async retry() {
    for (const terminal of this.terminals) terminal.id = null;
    if (this.state.phase === "open") this.set({ phase: "lost" });
    // A browser does not say why a WebSocket was refused; a plain request does.
    const status = await this.env.probe(`${this.agentUrl}/labs`);
    if (this.stopped) return;
    this.set({ phase: status === 401 ? "unauthorized" : "lost" });
    const delay = this.env.delay[Math.min(this.failures++, this.env.delay.length - 1)];
    this.timer = setTimeout(() => this.connect(), delay);
  }

  private receive(message: AgentMessage) {
    if (message.type === "lab.state") {
      // The first message on every connection.
      const reconnected = this.state.phase !== "open";
      this.failures = 0;
      // The agent repeats the operations it knows after this message.
      this.set({ phase: "open", labs: message.labs, ...(reconnected ? { operations: {} } : {}) });
      if (reconnected) for (const terminal of this.terminals) if (!terminal.ended) this.attach(terminal);
      return;
    }
    if (message.type === "lab.operation") {
      this.set({ operations: { ...this.state.operations, [message.lab]: message } });
      return;
    }
    // A channel this client has closed may still have messages on the way.
    const terminal = [...this.terminals].find((t) => t.id === message.channel);
    if (!terminal) return;
    if (message.type === "term.status") {
      terminal.writable = message.writable;
      terminal.handler.onStatus(message);
    } else if (message.type === "term.data") {
      terminal.handler.onData(fromBase64(message.data), message.replay);
    } else {
      terminal.id = null;
      terminal.ended = true;
      terminal.handler.onClosed(message);
    }
  }
}

/** One terminal of the page. Survives reconnects by opening a new channel. */
export class TerminalChannel {
  /** @internal */ id: number | null = null;
  /** @internal */ writable = false;
  /** @internal */ ended = false;

  readonly lab: string;
  readonly node: string;
  /** @internal */ readonly handler: TerminalHandler;
  private readonly connection: LabConnection;

  /** @internal */
  constructor(connection: LabConnection, lab: string, node: string, handler: TerminalHandler) {
    this.connection = connection;
    this.lab = lab;
    this.node = node;
    this.handler = handler;
  }

  write(text: string) {
    if (this.id === null || !this.writable) return;
    const bytes = new TextEncoder().encode(text);
    for (let i = 0; i < bytes.length; i += MAX_CHUNK) {
      this.connection.send({ type: "term.data", channel: this.id, data: toBase64(bytes.subarray(i, i + MAX_CHUNK)) });
    }
  }

  resize({ cols, rows }: Size) {
    if (this.id !== null && this.writable) {
      this.connection.send({ type: "term.resize", channel: this.id, cols, rows });
    }
  }

  /** Asks for the keyboard. onStatus reports it. */
  takeOver() {
    if (this.id !== null) this.connection.send({ type: "term.takeover", channel: this.id });
  }

  /** Starts over after the session has ended. */
  reopen() {
    if (!this.ended) return;
    this.ended = false;
    this.connection.attach(this);
  }

  close() {
    if (this.id !== null) this.connection.send({ type: "term.close", channel: this.id });
    this.id = null;
    this.connection.forget(this);
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(data: string): Uint8Array {
  return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
}
