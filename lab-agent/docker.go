package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"time"

	"github.com/moby/moby/client"
)

// Labels containerlab puts on every node it creates.
const (
	labLabel  = "containerlab"
	nodeLabel = "clab-node-name"
)

// sessionEnv marks every process of one terminal session. Docker has no API to
// kill an exec, and closing the attached stream leaves the process running, so
// cleanup finds the processes by this marker.
const sessionEnv = "LAB_AGENT_SESSION"

var (
	errNotLabNode = errors.New("container is not a containerlab node")
	errNotRunning = errors.New("container is not running")
)

type size struct{ Cols, Rows uint }

// terminal is one interactive TTY session inside a node.
type terminal interface {
	io.ReadWriter
	Resize(ctx context.Context, s size) error
	// ExitCode is valid once Read has returned io.EOF.
	ExitCode(ctx context.Context) (int, error)
	// Close kills the session's processes and releases the stream.
	Close(ctx context.Context) error
}

// backend finds the node and opens terminals in it.
type backend interface {
	// Resolve returns the container ID if name is a running containerlab node.
	Resolve(ctx context.Context, name string) (string, error)
	Open(ctx context.Context, containerID string, s size) (terminal, error)
}

type dockerBackend struct {
	cli *client.Client
	cmd []string
}

func isLabNode(labels map[string]string) bool {
	return labels[labLabel] != "" && labels[nodeLabel] != ""
}

func (b *dockerBackend) Resolve(ctx context.Context, name string) (string, error) {
	res, err := b.cli.ContainerInspect(ctx, name, client.ContainerInspectOptions{})
	if err != nil {
		return "", err
	}
	c := res.Container
	if c.Config == nil || !isLabNode(c.Config.Labels) {
		return "", fmt.Errorf("%s: %w", name, errNotLabNode)
	}
	if c.State == nil || !c.State.Running {
		return "", fmt.Errorf("%s: %w", name, errNotRunning)
	}
	return c.ID, nil
}

func (b *dockerBackend) Open(ctx context.Context, containerID string, s size) (terminal, error) {
	marker := sessionEnv + "=" + randomHex(16)
	console := client.ConsoleSize{Height: s.Rows, Width: s.Cols}
	created, err := b.cli.ExecCreate(ctx, containerID, client.ExecCreateOptions{
		TTY:          true,
		ConsoleSize:  console,
		AttachStdin:  true,
		AttachStdout: true,
		AttachStderr: true,
		Env:          []string{"TERM=xterm-256color", marker},
		Cmd:          b.cmd,
	})
	if err != nil {
		return nil, fmt.Errorf("create exec: %w", err)
	}
	t := &dockerTerminal{cli: b.cli, containerID: containerID, execID: created.ID, marker: marker}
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

func (t *dockerTerminal) ExitCode(ctx context.Context) (int, error) {
	res, err := t.cli.ExecInspect(ctx, t.execID, client.ExecInspectOptions{})
	if err == nil && res.Running {
		err = errors.New("exec is still running")
	}
	return res.ExitCode, err
}

// killScript signals every process carrying the marker passed as $1: HUP, as a
// closing terminal would send, then KILL for whatever is left after a second.
// It is itself started without the marker in its environment.
const killScript = `
kill_marked() {
  found=1
  for d in /proc/[0-9]*; do
    if tr '\0' '\n' < "$d/environ" 2>/dev/null | grep -qx "$2"; then
      kill -"$1" "${d#/proc/}" 2>/dev/null
      found=0
    fi
  done
  return $found
}
kill_marked HUP "$1" && sleep 1 && kill_marked KILL "$1"
exit 0
`

func (t *dockerTerminal) Close(ctx context.Context) error {
	defer t.stream.Close()
	if res, err := t.cli.ExecInspect(ctx, t.execID, client.ExecInspectOptions{}); err == nil && !res.Running {
		return nil
	}
	created, err := t.cli.ExecCreate(ctx, t.containerID, client.ExecCreateOptions{
		User: "0",
		Cmd:  []string{"sh", "-c", killScript, "lab-agent-cleanup", t.marker},
	})
	if err != nil {
		return fmt.Errorf("create cleanup exec: %w", err)
	}
	if _, err := t.cli.ExecStart(ctx, created.ID, client.ExecStartOptions{Detach: true}); err != nil {
		return fmt.Errorf("start cleanup exec: %w", err)
	}
	// Wait, so that shutting the agent down does not leave sessions behind.
	for {
		res, err := t.cli.ExecInspect(ctx, t.execID, client.ExecInspectOptions{})
		if err != nil {
			return fmt.Errorf("confirm cleanup: %w", err)
		}
		if !res.Running {
			return nil
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("session process still running: %w", ctx.Err())
		case <-time.After(100 * time.Millisecond):
		}
	}
}
