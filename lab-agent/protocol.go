package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
)

// The Go side of protocol/protocol.schema.json. TestProtocolMatchesSchema
// fails when the two disagree.

const maxDimension = 1000

type closeReason string

const (
	reasonExited      closeReason = "exited"
	reasonNodeStopped closeReason = "node-stopped"
	reasonRefused     closeReason = "refused"
	reasonError       closeReason = "error"
)

type size struct{ Cols, Rows uint }

func (s size) valid() bool {
	return s.Cols > 0 && s.Rows > 0 && s.Cols <= maxDimension && s.Rows <= maxDimension
}

// Client messages.

type termOpen struct {
	Type    string `json:"type"`
	Channel int    `json:"channel"`
	Lab     string `json:"lab"`
	Node    string `json:"node"`
	Cols    uint   `json:"cols"`
	Rows    uint   `json:"rows"`
}

type termInput struct {
	Type    string `json:"type"`
	Channel int    `json:"channel"`
	Data    []byte `json:"data"`
}

type termResize struct {
	Type    string `json:"type"`
	Channel int    `json:"channel"`
	Cols    uint   `json:"cols"`
	Rows    uint   `json:"rows"`
}

type termTakeover struct {
	Type    string `json:"type"`
	Channel int    `json:"channel"`
}

type termClose struct {
	Type    string `json:"type"`
	Channel int    `json:"channel"`
}

// Agent messages.

type termStatus struct {
	Type     string `json:"type"`
	Channel  int    `json:"channel"`
	Writable bool   `json:"writable"`
	Cols     uint   `json:"cols"`
	Rows     uint   `json:"rows"`
}

type termOutput struct {
	Type    string `json:"type"`
	Channel int    `json:"channel"`
	Data    []byte `json:"data"`
	Replay  bool   `json:"replay"`
}

type termClosed struct {
	Type     string      `json:"type"`
	Channel  int         `json:"channel"`
	Reason   closeReason `json:"reason"`
	ExitCode *int        `json:"exitCode,omitempty"`
	Message  string      `json:"message"`
}

type labState struct {
	Type string `json:"type"`
	Labs []lab  `json:"labs"`
}

type labAction string

const (
	actionDeploy  labAction = "deploy"
	actionDestroy labAction = "destroy"
)

type operationState string

const (
	operationRunning   operationState = "running"
	operationSucceeded operationState = "succeeded"
	operationFailed    operationState = "failed"
)

type labOperation struct {
	Type   string         `json:"type"`
	Lab    string         `json:"lab"`
	Action labAction      `json:"action"`
	State  operationState `json:"state"`
	Output string         `json:"output"`
}

// REST requests.

type deployRequest struct {
	Unit  string `json:"unit"`
	Fresh bool   `json:"fresh"`
}

type execRequest struct {
	Command string `json:"command"`
}

// REST answers.

type unit struct {
	ID          string `json:"id"`
	Page        string `json:"page"`
	Saved       bool   `json:"saved"`
	DeployError string `json:"deployError,omitempty"`
}

type execResult struct {
	ExitCode int    `json:"exitCode"`
	Stdout   string `json:"stdout"`
	Stderr   string `json:"stderr"`
}

type labList struct {
	Labs []lab `json:"labs"`
}

type lab struct {
	Name       string `json:"name"`
	Nodes      []node `json:"nodes"`
	Links      []link `json:"links"`
	LinksError string `json:"linksError,omitempty"`
}

type node struct {
	Name     string    `json:"name"`
	Kind     string    `json:"kind"`
	Image    string    `json:"image"`
	State    nodeState `json:"state"`
	Icon     string    `json:"icon,omitempty"`
	Position *position `json:"position,omitempty"`
}

type nodeState string

type position struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type link struct {
	Endpoints [2]endpoint `json:"endpoints"`
}

type endpoint struct {
	Node      string `json:"node"`
	Interface string `json:"interface"`
}

func newClientMessage(kind string) (any, error) {
	switch kind {
	case "term.open":
		return new(termOpen), nil
	case "term.data":
		return new(termInput), nil
	case "term.resize":
		return new(termResize), nil
	case "term.takeover":
		return new(termTakeover), nil
	case "term.close":
		return new(termClose), nil
	}
	return nil, fmt.Errorf("unknown message type %q", kind)
}

// decodeClient parses and validates one frame from the UI.
func decodeClient(data []byte) (any, error) {
	var head struct {
		Type    string `json:"type"`
		Channel int    `json:"channel"`
	}
	if err := json.Unmarshal(data, &head); err != nil {
		return nil, err
	}
	msg, err := newClientMessage(head.Type)
	if err != nil {
		return nil, err
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(msg); err != nil {
		return nil, err
	}
	if head.Channel < 1 {
		return nil, errors.New("bad channel")
	}
	valid := true
	switch m := msg.(type) {
	case *termOpen:
		valid = size{m.Cols, m.Rows}.valid()
	case *termResize:
		valid = size{m.Cols, m.Rows}.valid()
	}
	if !valid {
		return nil, errors.New("bad terminal size")
	}
	return msg, nil
}

func newTermStatus(channel int, writable bool, s size) termStatus {
	return termStatus{Type: "term.status", Channel: channel, Writable: writable, Cols: s.Cols, Rows: s.Rows}
}

func newTermOutput(channel int, data []byte, replay bool) termOutput {
	return termOutput{Type: "term.data", Channel: channel, Data: data, Replay: replay}
}

// ending says why a channel or session closed.
type ending struct {
	reason   closeReason
	exitCode *int
	message  string
}

func newTermClosed(channel int, e ending) termClosed {
	return termClosed{Type: "term.closed", Channel: channel, Reason: e.reason, ExitCode: e.exitCode, Message: e.message}
}

func newLabState(labs []lab) labState {
	return labState{Type: "lab.state", Labs: labs}
}

func newLabOperation(lab string, action labAction) labOperation {
	return labOperation{Type: "lab.operation", Lab: lab, Action: action, State: operationRunning}
}
