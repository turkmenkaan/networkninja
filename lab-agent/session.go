package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"sync"
	"time"
)

const (
	replayLimit = 256 << 10 // bytes of output kept per session
	inputQueue  = 64        // pending keystroke messages and resizes per session
	openLimit   = 10 * time.Second
)

// ring keeps the last limit bytes written to it.
type ring struct {
	buf     []byte
	limit   int
	dropped bool
}

func (r *ring) write(p []byte) {
	r.buf = append(r.buf, p...)
	// Let it grow to twice the limit, so that not every write moves memory.
	if len(r.buf) > 2*r.limit {
		r.buf = append(r.buf[:0], r.buf[len(r.buf)-r.limit:]...)
		r.dropped = true
	}
}

// replay returns a copy of the kept output. If older output is gone it starts
// after a line break, so that it does not begin inside an escape sequence.
func (r *ring) replay() []byte {
	b, dropped := r.buf, r.dropped
	if len(b) > r.limit {
		b, dropped = b[len(b)-r.limit:], true
	}
	if dropped {
		if i := bytes.IndexByte(b, '\n'); i >= 0 {
			b = b[i+1:]
		}
	}
	return bytes.Clone(b)
}

// sink receives the messages of one attached channel. send must not block
// forever; it may drop messages once the connection is gone.
type sink interface {
	send(msg any)
	// closeChannel tells the UI and frees the channel.
	closeChannel(a *attachment, e ending)
}

// attachment is one channel showing one session.
type attachment struct {
	sink    sink
	channel int
	session *session
}

type input struct {
	data   []byte
	resize size // used when data is nil
}

// session is the one terminal of a (lab, node). It outlives the channels that
// show it. attached[0] may type and sets the size; the others watch. The next
// one moves up when it detaches, or any of them when its user asks to.
type session struct {
	name        string
	containerID string
	term        terminal
	timeout     time.Duration
	onEnd       func(*session)
	inputs      chan input
	done        chan struct{} // closed when the session has ended
	cleaned     chan struct{} // closed when its processes are gone too

	mu       sync.Mutex
	ring     ring
	size     size
	attached []*attachment // attached[0] is the writer
	ended    bool
	idle     *time.Timer
	expires  time.Time
}

func startSession(name, containerID string, term terminal, s size, timeout time.Duration, onEnd func(*session)) *session {
	se := &session{
		name: name, containerID: containerID, term: term, timeout: timeout, onEnd: onEnd, size: s,
		inputs: make(chan input, inputQueue), done: make(chan struct{}), cleaned: make(chan struct{}),
		ring: ring{limit: replayLimit},
	}
	go se.pumpOutput()
	go se.pumpInput()
	return se
}

func (s *session) pumpOutput() {
	buf := make([]byte, 32<<10)
	for {
		n, err := s.term.Read(buf)
		if n > 0 {
			data := bytes.Clone(buf[:n])
			s.mu.Lock()
			s.ring.write(data)
			for _, a := range s.attached {
				a.sink.send(newTermOutput(a.channel, data, false))
			}
			s.mu.Unlock()
		}
		if err != nil {
			s.end(func() ending {
				ctx, cancel := context.WithTimeout(context.Background(), openLimit)
				defer cancel()
				return s.term.Ending(ctx)
			})
			return
		}
	}
}

// pumpInput is separate so that a program that does not read its input stalls
// only its own session, not the whole connection.
func (s *session) pumpInput() {
	for {
		select {
		case <-s.done:
			return
		case in := <-s.inputs:
			if in.data != nil {
				if _, err := s.term.Write(in.data); err != nil {
					return // Read fails as well and ends the session
				}
				continue
			}
			ctx, cancel := context.WithTimeout(context.Background(), openLimit)
			err := s.term.Resize(ctx, in.resize)
			cancel()
			select {
			case <-s.done: // a resize may race with the shell exiting
			default:
				if err != nil {
					log.Printf("%s: resize: %v", s.name, err)
				}
			}
		}
	}
}

func (s *session) enqueue(in input) {
	select {
	case s.inputs <- in:
	default:
		log.Printf("%s: input dropped, the program is not reading", s.name)
	}
}

func (s *session) resizeLocked(to size) {
	if to != s.size {
		s.size = to
		s.enqueue(input{resize: to})
	}
}

func (s *session) statusLocked(a *attachment) termStatus {
	return newTermStatus(a.channel, a == s.attached[0], s.size)
}

// attach adds a channel and sends it the replay. It reports false if the
// session has ended.
func (s *session) attach(a *attachment, want size) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ended {
		return false
	}
	if s.idle != nil {
		s.idle.Stop()
	}
	a.session = s
	s.attached = append(s.attached, a)
	if len(s.attached) == 1 {
		s.resizeLocked(want)
	}
	a.sink.send(s.statusLocked(a))
	if past := s.ring.replay(); len(past) > 0 {
		a.sink.send(newTermOutput(a.channel, past, true))
	}
	return true
}

func (s *session) detach(a *attachment) {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := slices.Index(s.attached, a)
	if i < 0 {
		return
	}
	s.attached = slices.Delete(s.attached, i, i+1)
	if s.ended {
		return
	}
	if len(s.attached) == 0 {
		s.expires = time.Now().Add(s.timeout)
		s.idle = time.AfterFunc(s.timeout, s.expire)
	} else if i == 0 {
		next := s.attached[0]
		next.sink.send(s.statusLocked(next))
	}
}

// takeOver makes a the writer. Its UI then sends the size it wants.
func (s *session) takeOver(a *attachment) {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := slices.Index(s.attached, a)
	if i <= 0 {
		return
	}
	previous := s.attached[0]
	s.attached = slices.Insert(slices.Delete(s.attached, i, i+1), 0, a)
	previous.sink.send(s.statusLocked(previous))
	a.sink.send(s.statusLocked(a))
}

func (s *session) write(a *attachment, data []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.attached) > 0 && s.attached[0] == a && len(data) > 0 {
		s.enqueue(input{data: data})
	}
}

func (s *session) resize(a *attachment, to size) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.attached) == 0 || s.attached[0] != a || to == s.size {
		return
	}
	s.resizeLocked(to)
	for _, other := range s.attached {
		other.sink.send(s.statusLocked(other))
	}
}

func (s *session) expire() {
	s.mu.Lock()
	// A channel may have come and gone while this timer was firing.
	if s.ended || len(s.attached) > 0 || time.Now().Before(s.expires) {
		s.mu.Unlock()
		return
	}
	s.mu.Unlock()
	s.end(func() ending { return ending{message: "unattended"} })
}

// end closes the session once: it tells the attached channels why, then kills
// what is left of it.
func (s *session) end(why func() ending) {
	s.mu.Lock()
	if s.ended {
		s.mu.Unlock()
		return
	}
	s.ended = true
	if s.idle != nil {
		s.idle.Stop()
	}
	s.mu.Unlock()
	close(s.done)

	e := why()
	s.mu.Lock()
	attached := s.attached
	s.attached = nil
	s.mu.Unlock()
	for _, a := range attached {
		a.sink.closeChannel(a, e)
	}

	ctx, cancel := context.WithTimeout(context.Background(), cleanupLimit)
	defer cancel()
	if err := s.term.Close(ctx); err != nil {
		log.Printf("%s: cleanup: %v", s.name, err)
	}
	log.Printf("%s: session ended: %s", s.name, e.message)
	s.onEnd(s)
	close(s.cleaned)
}

// errRefused means the request did not name a running containerlab node.
var errRefused = errors.New("refused")

type sessionKey struct{ lab, node string }

// sessions holds the agent's sessions, at most one live one per node.
type sessions struct {
	backend backend
	timeout time.Duration

	opening sync.Mutex // serializes open, so two tabs cannot both start one
	mu      sync.Mutex
	stopped bool
	live    map[sessionKey]*session
	all     map[*session]bool // also those still being cleaned up
}

func newSessions(b backend, timeout time.Duration) *sessions {
	return &sessions{backend: b, timeout: timeout, live: map[sessionKey]*session{}, all: map[*session]bool{}}
}

// open attaches a to the node's session, starting it if needed.
func (m *sessions) open(ctx context.Context, key sessionKey, a *attachment, want size) error {
	m.opening.Lock()
	defer m.opening.Unlock()
	// Finish even if the browser goes away meanwhile: giving up halfway could
	// leave a shell that nobody knows about.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), openLimit)
	defer cancel()

	// Looked up every time, so the labels are checked on every open and a
	// redeployed node gets a new session.
	nodes, err := m.backend.Nodes(ctx)
	if err != nil {
		return err
	}
	i := slices.IndexFunc(nodes, func(c nodeContainer) bool { return c.lab() == key.lab && c.name() == key.node })
	if i < 0 {
		return fmt.Errorf("%w: no containerlab node %q in lab %q", errRefused, key.node, key.lab)
	}
	c := nodes[i]
	if c.State != "running" {
		return fmt.Errorf("%w: the node is %s", errRefused, c.State)
	}

	m.mu.Lock()
	current := m.live[key]
	m.mu.Unlock()
	if current != nil && current.containerID == c.ID && current.attach(a, want) {
		return nil
	}

	term, err := m.backend.Open(ctx, c, want)
	if err != nil {
		return err
	}
	name := key.lab + "/" + key.node
	m.mu.Lock() // held until s is registered, so that onEnd cannot come first
	s := startSession(name, c.ID, term, want, m.timeout, func(s *session) {
		m.mu.Lock()
		defer m.mu.Unlock()
		delete(m.all, s)
		if m.live[key] == s {
			delete(m.live, key)
		}
	})
	if m.stopped {
		m.mu.Unlock()
		s.end(func() ending { return ending{message: "the agent is stopping"} })
		return errors.New("the agent is stopping")
	}
	m.live[key] = s
	m.all[s] = true
	m.mu.Unlock()
	log.Printf("%s: session started", name)
	if !s.attach(a, want) {
		return errors.New("the shell ended at once")
	}
	return nil
}

// closeAll ends every session and waits until their processes are gone.
func (m *sessions) closeAll() {
	m.opening.Lock() // let an open in progress finish
	defer m.opening.Unlock()
	m.mu.Lock()
	m.stopped = true
	all := make([]*session, 0, len(m.all))
	for s := range m.all {
		all = append(all, s)
	}
	m.mu.Unlock()
	for _, s := range all {
		go s.end(func() ending { return ending{message: "the agent is stopping"} })
	}
	for _, s := range all {
		<-s.cleaned
	}
}
