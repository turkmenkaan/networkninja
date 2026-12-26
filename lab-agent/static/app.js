"use strict";

// Wire protocol (phase 0):
//   binary frames, both ways: raw terminal bytes
//   text frames, to agent:    {"type":"resize","cols":N,"rows":N}
//   text frames, from agent:  {"type":"exit","code":N}
const status = document.getElementById("status");
const term = new Terminal({ cursorBlink: true, scrollback: 5000 });
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.open(document.getElementById("terminal"));
fit.fit();

const query = new URLSearchParams({
  token: new URLSearchParams(location.search).get("token") || "",
  cols: term.cols,
  rows: term.rows,
});
const ws = new WebSocket(`ws://${location.host}/ws?${query}`);
ws.binaryType = "arraybuffer";
const encoder = new TextEncoder();
let exitCode = null;

function sendSize() {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
  }
}

ws.onopen = () => {
  status.textContent = `connected ${term.cols}x${term.rows}`;
  sendSize(); // the window may have changed while connecting
  term.focus();
};
ws.onmessage = (event) => {
  if (typeof event.data === "string") {
    const message = JSON.parse(event.data);
    if (message.type === "exit") exitCode = message.code;
    return;
  }
  term.write(new Uint8Array(event.data));
};
ws.onclose = (event) => {
  status.textContent =
    exitCode !== null
      ? `session ended (exit ${exitCode}), reload to reconnect`
      : `disconnected (${event.reason || event.code}), reload to reconnect`;
};

term.onData((data) => {
  if (ws.readyState === WebSocket.OPEN) ws.send(encoder.encode(data));
});
term.onResize(({ cols, rows }) => {
  if (ws.readyState === WebSocket.OPEN) status.textContent = `connected ${cols}x${rows}`;
  sendSize();
});
new ResizeObserver(() => fit.fit()).observe(document.getElementById("terminal"));
