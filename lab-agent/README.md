# lab-agent

A small Go server that lists the containerlab labs running on a machine and puts
browser terminals into their nodes. This is phase 1 (agent MVP) of
[`docs/plans/lab-console.md`](../docs/plans/lab-console.md). The page it serves is a
plain test page; the real UI comes in phase 2.

Access to the Docker socket is effectively root on the machine that runs Docker.
Run this only on your own machine, and treat the URL it prints like a password.

## Build

From this directory, with only Docker installed:

```sh
docker build -t networkninja/lab-agent:phase1 .
```

The compiler needs roughly 300 MB of free memory. If your Docker VM is short of
that, cross-compile with Go 1.26 or later and package the result. Set `GOARCH` to
the VM's architecture (`arm64` on Apple silicon, usually `amd64` elsewhere):

```sh
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o dist/lab-agent .
docker build -f Dockerfile.prebuilt -t networkninja/lab-agent:phase1 .
```

## Run

From the directory that holds your labs (any parent of the `topology.clab.yml`
files):

```sh
docker run --rm --name lab-agent --network host \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$PWD":"$PWD":ro \
  networkninja/lab-agent:phase1
```

Open the URL it prints. Labs may be deployed or destroyed while it runs. Stop it
with Ctrl-C or `docker stop lab-agent`.

The second mount is for links only: containerlab records them in the topology file
and nowhere on the containers. The path must be the same inside and outside.
Without the mount everything else works, and each lab says why its links are
missing.

Options go after the image name:

- `-port 7690`: another port
- `-session-timeout 10m`: how long a terminal lives with no browser attached

## Reach it

**Linux:** open the printed URL on the same machine.

**macOS with a Linux VM:** containerlab, Docker and the agent all run in the VM,
and the agent listens on the VM's own `127.0.0.1`.

- Colima forwards that port to the Mac by itself, so the printed URL just works.
- For any other VM, forward the port over SSH:

  ```sh
  ssh -N -L 127.0.0.1:7690:127.0.0.1:7690 <user>@<vm>
  ```

Use the same port number on both sides. The agent compares the `Host` header with
its own port and answers `403 host not allowed` if they differ.

## How terminals behave

- **One session per node.** FRR images open `vtysh`, all others `sh`. Switching to
  another node detaches; the session keeps running, and coming back replays its
  last 256 KiB of output.
- **Two tabs on the same node** share that session. The tab that opened it first
  can type and sets the size. Later tabs watch, read-only, at that size. When the
  first tab leaves the node, the next one takes over. No tab can take a node away
  from another, and a reloaded tab goes to the back of the queue.
- **Unattended sessions** end after 10 minutes. That covers a reload, a closed
  laptop lid or a look at another node, without leaving shells in routers forever.
  A session with a tab attached never times out.
- **What ending a session kills:** the shell and everything still on its terminal,
  `&` jobs included. Daemons started from it keep running. Typing `exit` kills
  nothing else, as with `docker exec`.
- **If the agent is killed,** the next one removes the sessions it left behind when
  it starts. Sessions of another agent that is still running are left alone. Two
  agents (on different ports) each have their own session per node.

Limits: replay is raw output, so lines printed at another width wrap differently,
and a full-screen program such as `vi` may need a redraw (Ctrl-L) after a switch.

## API

Defined in [`protocol/protocol.schema.json`](protocol/protocol.schema.json), which is
the only place to change it. `protocol/protocol.ts` is generated from it, and a Go
test compares the schema with the Go types.

| Request | Answer |
|---|---|
| `GET /labs` | `LabList`: every lab with nodes, links, state, icons and positions |
| `GET /labs/{lab}` | `Lab`, or 404 |
| `GET /ws` | WebSocket for everything else, one JSON message per text frame |

| UI sends | Agent sends |
|---|---|
| `term.open`, `term.data`, `term.resize`, `term.close` | `term.status`, `term.data`, `term.closed`, `lab.state` |

The UI picks a channel number in `term.open`. The agent answers with `term.status`
(may this channel type, and at what size), then the replay, then live output.
`lab.state` carries all labs, on connect and after each change.

A UI must not send what its terminal emulator produces while it renders a message
with `replay: true`. Shells ask the terminal questions (BusyBox `sh` asks for the
cursor position), and answering an old one again would type into the shell.

After changing the schema, with Node 22.19 or later:

```sh
cd protocol && npm ci && npm run generate && npm run check
```

## Security checks

Every request, including those for the page's scripts, passes all of these:

- The agent listens on `127.0.0.1` only, and there is no option to change that.
- `Host` must be `127.0.0.1:<port>` or `localhost:<port>` (blocks DNS rebinding).
- `Origin` must match exactly if present. It is mandatory on the WebSocket.
- Authentication: the browser's cookie, or `Authorization: Bearer <token>` for other
  clients. The token is accepted in a URL only on `/`, which trades it for an
  `HttpOnly`, `SameSite=Strict` cookie and redirects to a clean address. Token and
  cookie are random and change at every start.
- Terminals open only in running containers that carry the labels `containerlab` and
  `clab-node-name`. This is checked again on every `term.open`.

Known limits: browsers send cookies to every port of a host, so another web server
on your `127.0.0.1` that you visit in the same browser can see the cookie. The token
is still visible in the terminal and in `docker logs`.

## Test

```sh
go vet ./... && go test -race ./...
```

The tests use a fake Docker, so they need neither Docker nor a lab.

## Vendored files

In `static/vendor/`, from the npm packages `@xterm/xterm` 6.0.0 and
`@xterm/addon-fit` 0.11.0 (both MIT), with the `sourceMappingURL` line removed.

## Notes for phase 2

- Nodes carry `icon` and `position` only if the topology sets the labels
  `graph-icon`, `graph-posX` and `graph-posY`. No lab does yet.
- A link endpoint's node may be a containerlab name such as `host` or `mgmt-net`
  instead of a node of the lab.
- The page must handle a read-only terminal: show it, and render at the size in
  `term.status` instead of fitting the window.
- `vtysh` prints a warning about a missing `/etc/frr/vtysh.conf` on every open. It
  comes from the lab image. An empty file in the labs would remove it.
