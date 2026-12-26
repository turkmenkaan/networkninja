import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { AgentMessage, ClientMessage } from "../../../../lab-agent/protocol/protocol";
import { LabConnection } from "./connection.ts";

class FakeSocket {
  readyState = 1;
  sent: ClientMessage[] = [];
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  receive(message: AgentMessage) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

function setup(status = 0, answer = () => new Response("")) {
  const requests: [string, RequestInit?][] = [];
  const sockets: FakeSocket[] = [];
  const env = {
    socket: () => {
      sockets.push(new FakeSocket());
      return sockets.at(-1) as unknown as WebSocket;
    },
    probe: async () => status,
    delay: [1],
    fetch: async (url: string, init?: RequestInit) => {
      requests.push([url, init]);
      return answer();
    },
  };
  const connection = new LabConnection("http://agent", env);
  connection.start();
  const seen: string[] = [];
  const terminal = connection.openTerminal("lab", "r1", {
    size: () => ({ cols: 80, rows: 24 }),
    onStatus: (s) => seen.push(`status ${s.writable}`),
    onData: (d, replay) => seen.push(`${replay ? "replay" : "data"} ${new TextDecoder().decode(d)}`),
    onClosed: (why) => seen.push(`closed ${why.reason}`),
  });
  return { connection, sockets, terminal, seen, requests };
}

const labs: AgentMessage = { type: "lab.state", labs: [] };
const status = (channel: number, writable: boolean): AgentMessage => ({ type: "term.status", channel, writable, cols: 80, rows: 24 });
const open = (channel: number): ClientMessage => ({ type: "term.open", channel, lab: "lab", node: "r1", cols: 80, rows: 24 });

test("a terminal opens once the agent answers, and types only when writable", () => {
  const { sockets: [ws], terminal, seen, connection } = setup();
  assert.deepEqual(ws.sent, []);
  ws.receive(labs);
  assert.deepEqual(ws.sent, [open(1)]);
  terminal.write("too early");
  ws.receive(status(1, false));
  terminal.write("read-only");
  terminal.resize({ cols: 1, rows: 1 });
  assert.equal(ws.sent.length, 1);
  ws.receive(status(1, true));
  terminal.write("é");
  assert.deepEqual(ws.sent[1], { type: "term.data", channel: 1, data: "w6k=" });
  ws.receive({ type: "term.data", channel: 1, data: "w6k=", replay: true });
  assert.deepEqual(seen, ["status false", "status true", "replay é"]);
  connection.stop();
});

test("a read-only terminal can ask for the keyboard", () => {
  const { sockets: [ws], terminal, connection } = setup();
  terminal.takeOver(); // not connected yet: nothing to ask
  ws.receive(labs);
  ws.receive(status(1, false));
  terminal.takeOver();
  assert.deepEqual(ws.sent, [open(1), { type: "term.takeover", channel: 1 }]);
  connection.stop();
});

test("a large paste is split and arrives whole", () => {
  const { sockets: [ws], terminal, connection } = setup();
  ws.receive(labs);
  ws.receive(status(1, true));
  const text = "0123456789".repeat(10_000);
  terminal.write(text);
  const parts = ws.sent.slice(1).map((m) => (m.type === "term.data" ? atob(m.data) : ""));
  assert.ok(parts.length > 1);
  assert.equal(parts.join(""), text);
  connection.stop();
});

test("terminals come back after a lost connection, except ended ones", async () => {
  const { connection, sockets, terminal, seen } = setup();
  sockets[0].receive(labs);
  const other = connection.openTerminal("lab", "r2", terminal.handler);
  sockets[0].receive({ type: "term.closed", channel: 2, reason: "exited", message: "" });
  sockets[0].close();
  assert.equal(connection.getState().phase, "lost");
  terminal.write("while disconnected");
  await sleep(20);
  assert.equal(sockets.length, 2);
  sockets[1].receive(labs);
  assert.deepEqual(sockets[1].sent, [open(3)]);
  assert.equal(connection.getState().phase, "open");
  other.reopen();
  assert.equal(sockets[1].sent.length, 2);
  assert.deepEqual(seen, ["closed exited"]);
  connection.stop();
});

test("a restarted agent is told apart from an absent one", async () => {
  for (const [code, phase] of [[401, "unauthorized"], [0, "lost"]] as const) {
    const { connection, sockets } = setup(code);
    sockets[0].receive(labs);
    sockets[0].close();
    await sleep(0);
    assert.equal(connection.getState().phase, phase);
    connection.stop();
  }
});

test("closing detaches, and late messages are ignored", () => {
  const { sockets: [ws], terminal, seen, connection } = setup();
  ws.receive(labs);
  terminal.close();
  assert.deepEqual(ws.sent[1], { type: "term.close", channel: 1 });
  ws.receive({ type: "term.data", channel: 1, data: "eA==", replay: false });
  assert.deepEqual(seen, []);
  connection.stop();
});

test("operations replace each other and are forgotten with the agent", async () => {
  const { sockets, connection } = setup();
  const op = (state: "running" | "failed"): AgentMessage => ({ type: "lab.operation", lab: "a", action: "deploy", state, output: "" });
  sockets[0].receive(labs);
  sockets[0].receive(op("running"));
  sockets[0].receive(op("failed"));
  sockets[0].receive(labs);
  assert.equal(connection.getState().operations.a.state, "failed");
  sockets[0].close();
  await sleep(20);
  sockets[1].receive(labs); // a restarted agent knows of none
  assert.deepEqual(connection.getState().operations, {});
  connection.stop();
});

test("requests", async () => {
  const ok = setup(0, () => new Response('{"exitCode":0,"stdout":"x","stderr":""}'));
  assert.equal((await ok.connection.exec("a b", "r1", "ls")).stdout, "x");
  assert.deepEqual(ok.requests, [["http://agent/labs/a%20b/nodes/r1/exec", { method: "POST", body: '{"command":"ls"}' }]]);
  ok.connection.stop();
  const accepted = setup(0, () => new Response(null, { status: 202 }));
  assert.equal(await accepted.connection.destroy("a"), undefined);
  accepted.connection.stop();
  const refused = setup(0, () => new Response("a is already running\n", { status: 409 }));
  await assert.rejects(refused.connection.deploy({ unit: "a", fresh: false }), { message: "a is already running" });
  refused.connection.stop();
  const gone = setup(0, () => {
    throw new TypeError("network");
  });
  await assert.rejects(gone.connection.unit("a"), /does not answer/);
  gone.connection.stop();
});
