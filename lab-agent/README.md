# lab-agent (phase 0 spike)

A small Go server that puts a browser terminal into one running containerlab
node. It opens `vtysh` in the node through the Docker Engine API and connects it
to an xterm.js page over a WebSocket. The full plan is in
[`docs/plans/lab-console.md`](../docs/plans/lab-console.md).

Access to the Docker socket is effectively root on the machine that runs Docker.
Run this only on your own machine, and treat the URL it prints like a password.

## Build

From this directory, with only Docker installed:

```sh
docker build -t networkninja/lab-agent:spike .
```

The compiler needs roughly 300 MB of free memory. If your Docker VM is short of
that, cross-compile with Go 1.26 or later and package the result. Set `GOARCH` to
the VM's architecture (`arm64` on Apple silicon, usually `amd64` elsewhere):

```sh
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o dist/lab-agent .
docker build -f Dockerfile.prebuilt -t networkninja/lab-agent:spike .
```

## Run

Deploy a lab first. The default node is `r1` of `bgp-ebgp-peering`. Its starting
config has no BGP, so `show ip bgp summary` lists a peer only once you have solved
the lab.

```sh
docker run --rm --name lab-agent --network host \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  -v /var/run/docker.sock:/var/run/docker.sock \
  networkninja/lab-agent:spike
```

Open the URL it prints. Stop it with Ctrl-C or `docker stop lab-agent`.

Options go after the image name:

- `-container clab-<lab>-<node>`: another FRR node (the command is always `vtysh`)
- `-port 7690`: another port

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

## Security checks

- It listens on `127.0.0.1` only, and there is no option to change that.
- `Host` must be `127.0.0.1:<port>` or `localhost:<port>` (blocks DNS rebinding).
- `Origin` must match exactly. It is mandatory on the WebSocket.
- The page and the WebSocket need the random token made at each start. The files
  under `/static/` do not: they are xterm.js and the page's own script and styles.
- The container must carry the labels `containerlab` and `clab-node-name`. This is
  checked at startup and again for every connection.

## Protocol

`GET /ws?token=…&cols=…&rows=…`, then:

- binary frames, both ways: raw terminal bytes
- text frame to the agent: `{"type":"resize","cols":120,"rows":40}`
- text frame from the agent: `{"type":"exit","code":0}`

## Test

```sh
go vet ./... && go test ./...
```

The tests use a fake terminal, so they need neither Docker nor a lab.

## Vendored files

In `static/vendor/`, from the npm packages `@xterm/xterm` 6.0.0 and
`@xterm/addon-fit` 0.11.0 (both MIT), with the `sourceMappingURL` line removed.

## What this means for phase 1

- **Closing the stream does not end the exec.** Docker leaves `vtysh` running and
  has no API to kill an exec. The agent marks each session with an environment
  variable and runs a second exec that kills the processes carrying it. That needs
  `sh`, `tr` and `grep` in the node, which holds for the FRR image used here.
- **A killed agent leaves sessions behind.** After `docker kill`, `vtysh` stayed
  alive in the router. Phase 1 should look for marked processes at startup and
  remove them.
- **One disconnect currently ends the session.** Keeping terminals alive with
  replay means separating the session's lifetime from the WebSocket's, and
  deciding how long an unattended session may live.
- **The labels are enough to find nodes.** `containerlab` holds the lab name,
  `clab-node-name` the node and `clab-topo-file` the topology path. Discovery may
  not need `containerlab inspect`. Links still come from the topology file, which
  the agent can only read if it is mounted.
- **The Go SDK has moved.** `github.com/docker/docker` is now
  `github.com/moby/moby/client`, with renamed calls: `ExecCreate`, `ExecAttach` and
  `ExecResize` instead of the `ContainerExec…` names in the plan.
- **Discovery and terminals need no privileges.** The agent ran with every
  capability dropped. Only deploy and destroy (phase 3) need `--privileged`.
- **The token is in the URL,** so it ends up in browser history. It changes at
  every start, but phase 1 could exchange it for something shorter-lived.
- **`vtysh` prints a warning** about a missing `/etc/frr/vtysh.conf` on every open.
  It comes from the lab image, not the agent. An empty file in the labs would
  remove it.
