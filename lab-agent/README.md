# lab-agent

A small Go server that starts, stops and lists containerlab labs on a machine and puts
browser terminals into their nodes. It serves the Lab Console: the lab's topology, where
a click on a node opens its terminal, and its objectives, which it can check. These are
phases 1 to 3 of
[`docs/plans/lab-console.md`](../docs/plans/lab-console.md).

Access to the Docker socket is effectively root on the machine that runs Docker.
Run this only on your own machine, and treat the URL it prints like a password.

## Build

From the repository root, with only Docker installed:

```sh
docker build -f lab-agent/Dockerfile -t networkninja/lab-agent:phase3 .
```

This compiles the page and the agent. The Go compiler alone needs roughly 300 MB of
free memory. If your Docker VM is short of that, build on the host with Node 22.19 and
Go 1.26 or later, and package the result. Set `GOARCH` to the VM's architecture
(`arm64` on Apple silicon, usually `amd64` elsewhere):

```sh
(cd web && npm ci && npm run build:console)
(cd lab-agent && CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o dist/lab-agent .)
docker build -f lab-agent/Dockerfile.prebuilt -t networkninja/lab-agent:phase3 .
```

## Run

In the directory where you keep your labs, or want to (on a Mac, inside your home
directory):

```sh
docker run --rm --name lab-agent --privileged --network host --pid host \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /var/run/netns:/var/run/netns \
  -v "$PWD":"$PWD" -w "$PWD" \
  networkninja/lab-agent:phase3
```

Open the URL it prints. Stop the agent with Ctrl-C or `docker stop lab-agent`; labs
keep running without it.

The directory must have the same path inside and outside, because Docker mounts the
labs' files from it. `--privileged` and the netns mount are what containerlab needs to
start and stop labs. Without them everything else works, also with a read-only
directory, and labs you deploy yourself appear by themselves:

```sh
docker run --rm --name lab-agent --network host \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$PWD":"$PWD":ro \
  networkninja/lab-agent:phase3
```

Options go after the image name:

- `-port 7690`: another port
- `-session-timeout 10m`: how long a terminal lives with no browser attached
- `-site https://networkninjas.app`: website that labs are downloaded from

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

## The page

The React components are in `web/src/components/lab-console/`, so the website can show
the same console later. `web/lab-console/` is the entry that bundles them for the
agent, fonts included: the page loads nothing from the internet.

- **Tabs:** a click on a node opens its tab. Tabs stay attached while hidden, so
  scrollback and programs such as `vi` are untouched when you come back. A reload keeps
  the tabs.
- **Layout:** a lab whose nodes all have the labels `graph-posX` and `graph-posY` is
  drawn at those positions. Any other lab is laid out automatically. `graph-icon`
  chooses the glyph; without it the image and name decide.
- **Under each node:** its AS number (from `router bgp`) and addresses, read from the
  running node every 5 seconds while the page is visible. They show what is configured
  now, so an unsolved lab gives nothing away. Containerlab's management address on
  `eth0` is left out. The tooltip has all addresses with their interfaces.
- **Copy and paste:** Cmd+C and Cmd+V on a Mac. Elsewhere Ctrl+C copies if text is
  selected and interrupts otherwise, Ctrl+Shift+C always copies, and Ctrl+V pastes.
- **Lost agent:** the page reconnects by itself. A restarted agent has a new token, so
  the page asks you to open the new URL; doing that in any window of the same browser is
  enough.

## Starting, stopping and checking labs

- **Start:** a lab page links to `/?unit=<id>`, which only shows that lab. Starting it
  takes a click, so no website can start one. The agent downloads the lab from the
  website to `<directory>/<id>` and runs `containerlab deploy`.
- **Your files stay.** Starting again uses the files that are there. "Start with fresh
  files" downloads them again and renames the old folder to `<id>.old-<time>`.
- **Stop** runs `containerlab destroy`. It deletes no files, but whatever was changed on
  the nodes and not saved is gone. This works for any containerlab lab, not only the
  website's.
- **One at a time:** the agent runs one deploy or destroy at once.
- **Objectives** come from the `tasks.yaml` beside the topology file. A check runs its
  command on the node; the page compares the answer
  (`web/src/lib/grading/check.ts`, to be shared with the Tier 2 grader). Results stay in
  the page. They do not reach the learner's progress on the website, which is another
  origin.

On a Mac, `write memory` in vtysh prints "can't chown configuration file" and
"Configuration write failed", because the VM's shared folders refuse `chown`. The
configuration is saved all the same.

## How terminals behave

- **One session per node.** FRR images open `vtysh`, all others `sh`. After a reload or
  a lost connection the session is still there, and its last 256 KiB of output are
  replayed.
- **Two windows on the same node** share that session. The window that opened it first
  can type and sets the size. Later ones watch, read-only, at that size. When the first
  window closes its terminal for that node, the next one gets the keyboard; showing
  another node is not enough. A watching window can also take the keyboard with "Type
  here instead". Nothing else moves it, and a reloaded window goes to the back of the
  queue.
- **Unattended sessions** end after 10 minutes. That covers a reload or a closed laptop
  lid, without leaving shells in routers forever. A session with a window attached
  never times out.
- **What ending a session kills:** the shell and everything still on its terminal,
  `&` jobs included. Daemons started from it keep running. Typing `exit` kills
  nothing else, as with `docker exec`.
- **If the agent is killed,** the next one removes the sessions it left behind when
  it starts. Sessions of another agent that is still running are left alone. Two
  agents (on different ports) each have their own session per node.

Limits: replay is raw output, so lines printed at another width wrap differently,
and a full-screen program such as `vi` may need a redraw (Ctrl-L) after a reload.

## API

Defined in [`protocol/protocol.schema.json`](protocol/protocol.schema.json), which is
the only place to change it. `protocol/protocol.ts` is generated from it, and a Go
test compares the schema with the Go types.

| Request | Answer |
|---|---|
| `GET /labs` | `LabList`: every lab with nodes, links, state, icons and positions |
| `GET /labs/{lab}` | `Lab`, or 404 |
| `POST /labs` | Starts a unit (`DeployRequest`). 202, 409 if it runs or the agent is busy, 501 without privileges |
| `DELETE /labs/{lab}` | Stops a lab. Same answers |
| `GET /labs/{lab}/tasks` | The lab's `tasks.yaml` as JSON, or `{"objectives":[]}` |
| `POST /labs/{lab}/nodes/{node}/exec` | Runs a shell command (`ExecRequest`), at most 40 seconds: `ExecResult` |
| `GET /units/{unit}` | `Unit`: whether its files are here and whether the agent can deploy |
| `GET /ws` | WebSocket for terminals and changes, one JSON message per text frame |

| UI sends | Agent sends |
|---|---|
| `term.open`, `term.data`, `term.resize`, `term.takeover`, `term.close` | `term.status`, `term.data`, `term.closed`, `lab.state`, `lab.operation` |

The UI picks a channel number in `term.open`. The agent answers with `term.status`
(may this channel type, and at what size), then the replay, then live output.
`lab.state` carries all labs, on connect and after each change. `lab.operation` reports a
start or stop, with containerlab's output.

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
- `Origin` must match exactly if present. It is mandatory on the WebSocket and on
  every request that is not a GET.
- Authentication: the browser's cookie, or `Authorization: Bearer <token>` for other
  clients. The token is accepted in a URL only on `/`, which trades it for an
  `HttpOnly`, `SameSite=Lax` cookie and redirects to a clean address. Lax, not Strict,
  so that a link on the website can open the console. Token and
  cookie are random and change at every start.
- Terminals open only in running containers that carry the labels `containerlab` and
  `clab-node-name`. This is checked again on every `term.open`, and for
  every command of a check.
- Labs come only from the `-site` website. Unit names, archive paths, file types and
  sizes are checked before anything is written.

Known limits: browsers send cookies to every port of a host, so another web server
on your `127.0.0.1` that you visit in the same browser can see the cookie. The token
is still visible in the terminal and in `docker logs`.

## Test

```sh
go vet ./... && go test -race ./...
```

The tests use a fake Docker, so they need neither Docker nor a lab. The page's layout
and connection logic have their own: `cd web && npm test` (Node 22.19 or later).

## Third-party files

The page contains React, xterm.js, Tailwind's reset and the fonts Hanken Grotesk and
JetBrains Mono. The build collects their licenses in `/assets/licenses.txt`. The image is
based on containerlab's own, `ghcr.io/srl-labs/clab`.

## Open points

- The image is not published. Until it is, lab pages show no link to the console; set
  `NEXT_PUBLIC_LAB_CONSOLE=1` when building the website to turn it on.
- No lab sets the `graph-*` labels yet. The automatic layout draws all labs in
  `content/` without overlaps (a test checks this), so labels are only needed where an
  author wants a different picture.
