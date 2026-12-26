package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"slices"
	"time"
)

const (
	maxRequest   = 64 << 10
	maxOutput    = 16 << 10 // of a deploy, shown in the UI
	execLimit    = 45 * time.Second
	maxExecBytes = 1 << 20
)

var ansi = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]`)

// startOperation runs a deploy or destroy in the background and reports it to
// every connection as lab.operation. It returns false while another one runs:
// containerlab runs share the management network.
func (s *server) startOperation(lab string, action labAction, run func(ctx context.Context, out io.Writer) error) bool {
	s.labsMu.Lock()
	defer s.labsMu.Unlock()
	if s.operating {
		return false
	}
	s.operating = true
	op := newLabOperation(lab, action)
	s.reportLocked(op)
	s.background.Go(func() {
		out := &operationOutput{s: s, op: op}
		err := run(s.ctx, out)
		if err != nil {
			log.Printf("%s %s: %v", action, lab, err)
			io.WriteString(out, err.Error()+"\n")
		} else {
			log.Printf("%s %s: done", action, lab)
		}
		// First, so that the UI knows the outcome's labs before the outcome.
		if err := s.refreshLabs(nil); err != nil && s.ctx.Err() == nil {
			log.Printf("refresh labs: %v", err)
		}
		s.labsMu.Lock()
		defer s.labsMu.Unlock()
		s.operating = false
		out.op.State = operationSucceeded
		if err != nil {
			out.op.State = operationFailed
		}
		s.reportLocked(out.op)
	})
	return true
}

func (s *server) reportLocked(op labOperation) {
	s.operations[op.Lab] = op
	for c := range s.conns {
		c.send(op)
	}
}

type operationOutput struct {
	s  *server
	op labOperation
}

func (o *operationOutput) Write(p []byte) (int, error) {
	o.s.labsMu.Lock()
	defer o.s.labsMu.Unlock()
	text := o.op.Output + string(ansi.ReplaceAll(p, nil))
	if len(text) > maxOutput {
		text = text[len(text)-maxOutput:]
	}
	o.op.Output = text
	o.s.reportLocked(o.op)
	return len(p), nil
}

func (s *server) getUnit(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("unit")
	if !validUnit(id) {
		refuse(w, r, http.StatusBadRequest, "not a unit name")
		return
	}
	writeJSON(w, unit{
		ID:          id,
		Page:        s.runner.site + "/units/" + id,
		Saved:       s.runner.saved(id),
		DeployError: s.runner.unavailable,
	})
}

func (s *server) deployLab(w http.ResponseWriter, r *http.Request) {
	var req deployRequest
	if !readJSON(w, r, &req) {
		return
	}
	if !validUnit(req.Unit) {
		refuse(w, r, http.StatusBadRequest, "not a unit name")
		return
	}
	nodes, ok := s.nodesOf(w, r, req.Unit)
	if !ok {
		return
	}
	// A deploy would replace the nodes. Those of a failed one may go.
	running := func(c nodeContainer) bool { return c.State == "running" }
	if slices.ContainsFunc(nodes, running) && !s.deployFailed(req.Unit) {
		refuse(w, r, http.StatusConflict, req.Unit+" is already running")
		return
	}
	s.operate(w, r, req.Unit, actionDeploy, func(ctx context.Context, out io.Writer) error {
		return s.runner.deploy(ctx, req.Unit, req.Fresh, out)
	})
}

func (s *server) deployFailed(lab string) bool {
	s.labsMu.Lock()
	defer s.labsMu.Unlock()
	op := s.operations[lab]
	return op.Action == actionDeploy && op.State == operationFailed
}

func (s *server) destroyLab(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("lab")
	nodes, ok := s.nodesOf(w, r, name)
	if !ok {
		return
	}
	if len(nodes) == 0 {
		refuse(w, r, http.StatusNotFound, "no such containerlab lab")
		return
	}
	s.operate(w, r, name, actionDestroy, func(ctx context.Context, out io.Writer) error {
		return s.runner.destroy(ctx, nodes[0].Labels[topoLabel], out)
	})
}

func (s *server) operate(w http.ResponseWriter, r *http.Request, lab string, action labAction, run func(context.Context, io.Writer) error) {
	if s.runner.unavailable != "" {
		refuse(w, r, http.StatusNotImplemented, s.runner.unavailable)
		return
	}
	if !s.startOperation(lab, action, run) {
		refuse(w, r, http.StatusConflict, "another lab is being started or stopped; try again when that is done")
		return
	}
	w.WriteHeader(http.StatusAccepted)
}

func (s *server) getTasks(w http.ResponseWriter, r *http.Request) {
	nodes, ok := s.nodesOf(w, r, r.PathValue("lab"))
	if !ok {
		return
	}
	if len(nodes) == 0 {
		refuse(w, r, http.StatusNotFound, "no such containerlab lab")
		return
	}
	tasks, err := readTasks(nodes[0].Labels[topoLabel])
	if err != nil {
		refuse(w, r, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, tasks)
}

func (s *server) execOnNode(w http.ResponseWriter, r *http.Request) {
	var req execRequest
	if !readJSON(w, r, &req) {
		return
	}
	nodes, ok := s.nodesOf(w, r, r.PathValue("lab"))
	if !ok {
		return
	}
	i := slices.IndexFunc(nodes, func(c nodeContainer) bool {
		return c.name() == r.PathValue("node") && c.State == "running"
	})
	if i < 0 {
		refuse(w, r, http.StatusNotFound, "no running node has that name")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), execLimit)
	defer cancel()
	res, err := s.backend.Exec(ctx, nodes[i], req.Command)
	if errors.Is(err, context.DeadlineExceeded) {
		refuse(w, r, http.StatusGatewayTimeout, "the command took too long")
		return
	}
	if err != nil {
		refuse(w, r, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, res)
}

// nodesOf returns the containers of a lab, or answers the request itself.
func (s *server) nodesOf(w http.ResponseWriter, r *http.Request, lab string) ([]nodeContainer, bool) {
	nodes, err := s.backend.Nodes(r.Context())
	if err != nil {
		refuse(w, r, http.StatusBadGateway, err.Error())
		return nil, false
	}
	return slices.DeleteFunc(nodes, func(c nodeContainer) bool { return c.lab() != lab }), true
}

func readJSON(w http.ResponseWriter, r *http.Request, into any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxRequest))
	dec.DisallowUnknownFields()
	if err := dec.Decode(into); err != nil {
		refuse(w, r, http.StatusBadRequest, "bad request: "+err.Error())
		return false
	}
	return true
}
