"use strict";

// Plain test page for the agent protocol (protocol/protocol.schema.json).
// It shows one node at a time: switching detaches from the old node, whose
// session stays alive in the agent, and replays the new node's output.

const labList = document.getElementById("labs");
const status = document.getElementById("status");
const holder = document.getElementById("terminal");
const encoder = new TextEncoder();

let labs = [];
let current = null; // the shown terminal, see openNode
let nextChannel = 1;

const ws = new WebSocket(`ws://${location.host}/ws`);
const send = (message) => {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
};

function toBase64(text) {
  let binary = "";
  for (const byte of encoder.encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const fromBase64 = (data) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

function openNode(lab, node) {
  if (current) {
    if (current.open) send({ type: "term.close", channel: current.channel });
    current.term.dispose();
  }
  const term = new Terminal({ cursorBlink: true, scrollback: 5000 });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(holder);
  fit.fit();
  const view = { lab, node, term, fit, channel: nextChannel++, open: true, writable: false, replaying: 0 };
  current = view;

  term.onData((data) => {
    // While replaying, this is the terminal answering old questions.
    if (view.open && view.writable && !view.replaying) {
      send({ type: "term.data", channel: view.channel, data: toBase64(data) });
    }
  });
  term.onResize(({ cols, rows }) => {
    if (view.open && view.writable) send({ type: "term.resize", channel: view.channel, cols, rows });
  });
  send({ type: "term.open", channel: view.channel, lab, node, cols: term.cols, rows: term.rows });
  history.replaceState(null, "", `#${encodeURIComponent(lab)}/${encodeURIComponent(node)}`);
  status.textContent = `${lab} / ${node}: opening`;
  term.focus();
  drawLabs();
}

function onStatus(message) {
  const view = current;
  const promoted = message.writable && !view.writable;
  view.writable = message.writable;
  view.term.options.disableStdin = !message.writable;
  if (!message.writable) {
    view.term.resize(message.cols, message.rows);
  } else if (promoted) {
    view.fit.fit();
    send({ type: "term.resize", channel: view.channel, cols: view.term.cols, rows: view.term.rows });
  }
  const access = message.writable ? "" : " (read-only: another tab opened this node first)";
  status.textContent = `${view.lab} / ${view.node}: ${message.cols}x${message.rows}${access}`;
}

function onOutput(message) {
  const view = current;
  if (message.replay) {
    view.replaying++;
    view.term.write(fromBase64(message.data), () => view.replaying--);
  } else {
    view.term.write(fromBase64(message.data));
  }
}

ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.type === "lab.state") {
    labs = message.labs;
    drawLabs();
    return;
  }
  // Late messages of a channel this page has already closed.
  if (!current || message.channel !== current.channel) return;
  if (message.type === "term.status") onStatus(message);
  if (message.type === "term.data") onOutput(message);
  if (message.type === "term.closed") {
    current.open = false;
    status.textContent = `${current.lab} / ${current.node}: closed, ${message.message}`;
  }
};

ws.onopen = () => {
  status.textContent = "Choose a node";
  const [lab, node] = location.hash.slice(1).split("/").map(decodeURIComponent);
  if (lab && node) openNode(lab, node);
};
ws.onclose = (event) => {
  if (current) current.open = false;
  status.textContent = `Disconnected (${event.reason || event.code}). Reload to reconnect.`;
};

function element(tag, text) {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
}

function drawLabs() {
  const focused = document.activeElement?.dataset?.node;
  labList.replaceChildren(
    ...(labs.length ? [] : [element("p", "No labs. Deploy one and it appears here.")]),
    ...labs.flatMap((lab) => [
      element("h2", lab.name),
      ...lab.nodes.map((node) => {
        const button = element("button", `${node.name} (${node.state})`);
        button.title = `${node.kind}, ${node.image}`;
        button.dataset.node = `${lab.name}/${node.name}`;
        button.disabled = node.state !== "running";
        button.ariaPressed = String(current?.lab === lab.name && current?.node === node.name);
        button.onclick = () => openNode(lab.name, node.name);
        return button;
      }),
      element(
        "p",
        lab.links.map((l) => l.endpoints.map((e) => `${e.node}:${e.interface}`).join(" - ")).join(", "),
      ),
      ...(lab.linksError ? [element("p", `Links: ${lab.linksError}`)] : []),
    ]),
  );
  if (focused) labList.querySelector(`[data-node="${CSS.escape(focused)}"]`)?.focus();
}

new ResizeObserver(() => {
  if (current?.open && current.writable) current.fit.fit();
}).observe(holder);
