package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/containerd/errdefs"
	"github.com/moby/moby/api/pkg/stdcopy"
	"github.com/moby/moby/api/types/container"
	"github.com/moby/moby/client"
)

// sessionEnv marks every process of one terminal session, as
// <agent ID>.<session ID>. Docker has no API to kill an exec, and closing the
// attached stream leaves the process running, so cleanup finds the processes
// by this marker.
const sessionEnv = "LAB_AGENT_SESSION"

const cleanupLimit = 8 * time.Second // docker stop allows 10

// terminal is one interactive TTY exec inside a node.
type terminal interface {
	io.ReadWriter
	Resize(ctx context.Context, s size) error
	// Ending says why Read failed. Call it only after that.
	Ending(ctx context.Context) ending
	// Close kills the session's processes and releases the stream.
	Close(ctx context.Context) error
}

// backend is what the agent needs from Docker.
type backend interface {
	// Nodes returns all containerlab nodes and no other container.
	Nodes(ctx context.Context) ([]nodeContainer, error)
	// Open starts a terminal. c must come from Nodes.
	Open(ctx context.Context, c nodeContainer, s size) (terminal, error)
	// Exec runs a shell command to its end. c must come from Nodes.
	Exec(ctx context.Context, c nodeContainer, command string) (execResult, error)
}

type dockerBackend struct {
	cli     *client.Client
	agentID string
}

func labFilter() client.Filters {
	return client.Filters{}.Add("label", labLabel, nodeLabel)
}

func (b *dockerBackend) Nodes(ctx context.Context) ([]nodeContainer, error) {
	res, err := b.cli.ContainerList(ctx, client.ContainerListOptions{All: true, Filters: labFilter()})
	if err != nil {
		return nil, fmt.Errorf("list containers: %w", err)
	}
	var nodes []nodeContainer
	for _, c := range res.Items {
		// Do not depend on the filter alone: this check guards every exec.
		if isLabNode(c.Labels) {
			nodes = append(nodes, nodeContainer{ID: c.ID, Image: c.Image, State: nodeState(c.State), Labels: c.Labels})
		}
	}
	return nodes, nil
}

// Watch calls changed after container events that can change the answer of
// Nodes, and whenever it (re)connects to the event stream.
func (b *dockerBackend) Watch(ctx context.Context, changed func()) {
	relevant := []string{"create", "start", "die", "destroy", "pause", "unpause", "rename"}
	for ctx.Err() == nil {
		events := b.cli.Events(ctx, client.EventsListOptions{
			Filters: labFilter().Add("type", "container").Add("event", relevant...),
		})
		changed()
		err := func() error {
			for {
				select {
				case <-events.Messages:
					changed()
				case err := <-events.Err:
					return err
				}
			}
		}()
		if ctx.Err() == nil {
			log.Printf("docker events: %v; reconnecting", err)
		}
		select {
		case <-ctx.Done():
		case <-time.After(time.Second):
		}
	}
}

func (b *dockerBackend) Open(ctx context.Context, c nodeContainer, s size) (terminal, error) {
	marker := sessionEnv + "=" + b.agentID + "." + randomHex(8)
	console := client.ConsoleSize{Height: s.Rows, Width: s.Cols}
	created, err := b.cli.ExecCreate(ctx, c.ID, client.ExecCreateOptions{
		TTY:          true,
		ConsoleSize:  console,
		AttachStdin:  true,
		AttachStdout: true,
		AttachStderr: true,
		Env:          []string{"TERM=xterm-256color", marker},
		Cmd:          shellFor(c.Image),
	})
	if err != nil {
		return nil, fmt.Errorf("create exec: %w", err)
	}
	t := &dockerTerminal{cli: b.cli, containerID: c.ID, execID: created.ID, marker: marker}
	t.stream, err = b.cli.ExecAttach(ctx, created.ID, client.ExecAttachOptions{TTY: true, ConsoleSize: console})
	if err != nil {
		return nil, fmt.Errorf("attach exec: %w", err)
	}
	return t, nil
}

type dockerTerminal struct {
	cli         *client.Client
	containerID string
	execID      string
	marker      string
	stream      client.ExecAttachResult
}

func (t *dockerTerminal) Read(p []byte) (int, error)  { return t.stream.Reader.Read(p) }
func (t *dockerTerminal) Write(p []byte) (int, error) { return t.stream.Conn.Write(p) }

func (t *dockerTerminal) Resize(ctx context.Context, s size) error {
	_, err := t.cli.ExecResize(ctx, t.execID, client.ExecResizeOptions{Height: s.Rows, Width: s.Cols})
	return err
}

func (t *dockerTerminal) Ending(ctx context.Context) ending {
	stopped := ending{reason: reasonNodeStopped, message: "the node stopped"}
	// The stream of a stopping container ends a moment before Docker reports
	// the container as stopped; its processes get SIGKILL (128+9).
	for deadline := time.Now().Add(2 * time.Second); ; {
		c, err := t.cli.ContainerInspect(ctx, t.containerID, client.ContainerInspectOptions{})
		if errdefs.IsNotFound(err) {
			return stopped
		}
		if err != nil {
			return ending{reason: reasonError, message: err.Error()}
		}
		if state := c.Container.State; state == nil || state.Status != container.StateRunning && state.Status != container.StatePaused {
			return stopped
		}
		exec, err := t.cli.ExecInspect(ctx, t.execID, client.ExecInspectOptions{})
		if err == nil && !exec.Running && exec.ExitCode != 137 || time.Now().After(deadline) {
			if err != nil {
				return ending{reason: reasonError, message: err.Error()}
			}
			if exec.Running {
				return ending{reason: reasonError, message: "lost the connection to the shell"}
			}
			return ending{
				reason:   reasonExited,
				exitCode: &exec.ExitCode,
				message:  fmt.Sprintf("the shell exited with code %d", exec.ExitCode),
			}
		}
		select {
		case <-ctx.Done():
			return ending{reason: reasonError, message: ctx.Err().Error()}
		case <-time.After(100 * time.Millisecond):
		}
	}
}

// sessionProcs prints "<pid> <marker>" for every marked process that is still
// on a terminal. A daemon a learner started from the shell inherits the marker
// too, but has left the terminal, and must survive as it would after
// docker exec.
const sessionProcs = `
session_procs() {
  for d in /proc/[0-9]*; do
    stat=$(cat "$d/stat" 2>/dev/null) || continue
    set -- ${stat##*) } # state ppid pgrp session tty_nr ...
    [ "${5:-0}" != 0 ] || continue
    marker=$(tr '\0' '\n' < "$d/environ" 2>/dev/null | grep "^` + sessionEnv + `=") || continue
    echo "${d#/proc/} $marker"
  done
}
`

// killScript ends the sessions whose markers are its arguments: HUP, as a
// closing terminal would send, then KILL for whatever is left after a second.
// It lists the processes first, because once the shell is gone its background
// jobs no longer count as being on a terminal. It is itself started without a
// marker.
const killScript = sessionProcs + `
pids=$(session_procs | while read -r pid marker; do
  case " $* " in *" $marker "*) echo "$pid";; esac
done)
[ -n "$pids" ] || exit 0
kill -HUP $pids 2>/dev/null
sleep 1
kill -KILL $pids 2>/dev/null
exit 0
`

func (t *dockerTerminal) Close(ctx context.Context) error {
	defer t.stream.Close()
	over := func() (bool, error) {
		res, err := t.cli.ExecInspect(ctx, t.execID, client.ExecInspectOptions{})
		if errdefs.IsNotFound(err) {
			return true, nil // removed with its container
		}
		return err == nil && !res.Running, err
	}
	if done, err := over(); done || err != nil {
		return err
	}
	if _, err := runScript(ctx, t.cli, t.containerID, killScript, t.marker); err != nil {
		if done, _ := over(); done { // the container stopped meanwhile
			return nil
		}
		return err
	}
	for {
		if done, err := over(); done || err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("session process still running: %w", ctx.Err())
		case <-time.After(50 * time.Millisecond):
		}
	}
}

// runScript runs a shell script as root in a container and returns its output.
func runScript(ctx context.Context, cli *client.Client, containerID, script string, args ...string) (string, error) {
	res, err := runExec(ctx, cli, containerID, "0", append([]string{"sh", "-c", script, "lab-agent"}, args...))
	return res.Stdout, err
}

func (b *dockerBackend) Exec(ctx context.Context, c nodeContainer, command string) (execResult, error) {
	// Docker cannot stop an exec, so the node ends one that hangs, before
	// execLimit does.
	limit := strconv.Itoa(int((execLimit - 5*time.Second).Seconds()))
	return runExec(ctx, b.cli, c.ID, "", []string{"timeout", limit, "sh", "-c", command})
}

func runExec(ctx context.Context, cli *client.Client, containerID, user string, cmd []string) (execResult, error) {
	created, err := cli.ExecCreate(ctx, containerID, client.ExecCreateOptions{
		User:         user,
		AttachStdout: true,
		AttachStderr: true,
		Cmd:          cmd,
	})
	if err != nil {
		return execResult{}, fmt.Errorf("create exec: %w", err)
	}
	stream, err := cli.ExecAttach(ctx, created.ID, client.ExecAttachOptions{})
	if err != nil {
		return execResult{}, fmt.Errorf("start exec: %w", err)
	}
	defer stream.Close()
	// Reads do not watch ctx by themselves.
	defer context.AfterFunc(ctx, stream.Close)()
	stdout, stderr := &cappedBuffer{}, &cappedBuffer{}
	if _, err := stdcopy.StdCopy(stdout, stderr, stream.Reader); err != nil {
		return execResult{}, errors.Join(err, ctx.Err())
	}
	res, err := cli.ExecInspect(ctx, created.ID, client.ExecInspectOptions{})
	if err != nil {
		return execResult{}, fmt.Errorf("inspect exec: %w", err)
	}
	return execResult{ExitCode: res.ExitCode, Stdout: stdout.String(), Stderr: stderr.String()}, nil
}

// cappedBuffer keeps the first maxExecBytes and drops the rest.
type cappedBuffer struct{ bytes.Buffer }

func (b *cappedBuffer) Write(p []byte) (int, error) {
	b.Buffer.Write(p[:min(len(p), maxExecBytes-b.Len())])
	return len(p), nil
}

const listScript = sessionProcs + `
session_procs | cut -d' ' -f2 | sort -u
`

// markerPattern matches current markers only. Phase 0 markers named no agent,
// so nothing tells whether their agent still runs, and they are left alone.
var markerPattern = regexp.MustCompile(`^` + sessionEnv + `=([0-9a-f]{16})\.[0-9a-f]{16}$`)

// staleMarkers returns the markers in a process listing whose agent is gone.
func staleMarkers(listing string, alive func(agentID string) bool) []string {
	var stale []string
	for line := range strings.Lines(listing) {
		marker := strings.TrimSpace(line)
		if m := markerPattern.FindStringSubmatch(marker); m != nil && !alive(m[1]) {
			stale = append(stale, marker)
		}
	}
	return stale
}

// RemoveStale ends the sessions that killed agents left in running nodes.
func (b *dockerBackend) RemoveStale(ctx context.Context, alive func(agentID string) bool) error {
	nodes, err := b.Nodes(ctx)
	if err != nil {
		return err
	}
	nodes = slices.DeleteFunc(nodes, func(c nodeContainer) bool { return c.State != "running" })
	var wg sync.WaitGroup
	slots := make(chan struct{}, 8)
	for _, c := range nodes {
		wg.Go(func() {
			slots <- struct{}{}
			defer func() { <-slots }()
			listing, err := runScript(ctx, b.cli, c.ID, listScript)
			stale := staleMarkers(listing, alive)
			if err == nil && len(stale) > 0 {
				_, err = runScript(ctx, b.cli, c.ID, killScript, stale...)
			}
			if err != nil {
				log.Printf("look for old sessions on %s/%s: %v", c.lab(), c.name(), err)
			} else if len(stale) > 0 {
				log.Printf("removed %d old session(s) on %s/%s", len(stale), c.lab(), c.name())
			}
		})
	}
	wg.Wait()
	return nil
}
