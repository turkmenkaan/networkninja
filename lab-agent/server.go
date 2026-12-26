package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// The Lab Console, built from web/ (see static/README.md).
//
//go:embed static
var staticFiles embed.FS

const uiMissing = "This agent was built without its page. See lab-agent/static/README.md."

const (
	maxMessage   = 1 << 20 // one frame from the UI; bounds a single paste
	writeLimit   = 10 * time.Second
	pingInterval = 30 * time.Second
	settleTime   = 200 * time.Millisecond // a deploy causes many events at once
)

type server struct {
	backend  backend
	sessions *sessions
	token    string   // in the printed URL, or as a bearer token
	cookie   string   // value of the browser's cookie
	name     string   // name of that cookie
	hosts    []string // accepted Host values, e.g. 127.0.0.1:7690
	ui       fs.FS    // the built page
	ctx      context.Context

	runner     *labRunner
	background sync.WaitGroup // operations

	labsMu     sync.Mutex
	labs       []lab
	conns      map[*conn]bool
	operations map[string]labOperation // the latest of each lab
	operating  bool
}

func newServer(ctx context.Context, b backend, runner *labRunner, timeout time.Duration, port string) *server {
	ui, err := fs.Sub(staticFiles, "static/ui")
	if err != nil {
		panic(err) // the path is a constant
	}
	return &server{
		ui:      ui,
		backend: b, sessions: newSessions(b, timeout), ctx: ctx, conns: map[*conn]bool{},
		runner: runner, operations: map[string]labOperation{},
		token: randomHex(32), cookie: randomHex(32),
		// Browsers do not separate cookies by port, so the name has to.
		name:  "lab_agent_" + port,
		hosts: []string{"127.0.0.1:" + port, "localhost:" + port},
	}
}

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b) // never returns an error since Go 1.24
	return hex.EncodeToString(b)
}

func (s *server) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		if _, err := fs.Stat(s.ui, "index.html"); err != nil {
			refuse(w, r, http.StatusNotImplemented, uiMissing)
			return
		}
		http.ServeFileFS(w, r, s.ui, "index.html")
	})
	mux.Handle("GET /assets/", http.FileServerFS(s.ui))
	mux.HandleFunc("GET /labs", s.getLabs)
	mux.HandleFunc("GET /labs/{lab}", s.getLab)
	mux.HandleFunc("GET /units/{unit}", s.getUnit)
	mux.HandleFunc("POST /labs", s.deployLab)
	mux.HandleFunc("DELETE /labs/{lab}", s.destroyLab)
	mux.HandleFunc("GET /labs/{lab}/tasks", s.getTasks)
	mux.HandleFunc("POST /labs/{lab}/nodes/{node}/exec", s.execOnNode)
	mux.HandleFunc("GET /ws", s.serveSocket)
	return s.guard(mux)
}

func same(got, want string) bool {
	return want != "" && subtle.ConstantTimeCompare([]byte(got), []byte(want)) == 1
}

// guard makes every safety check, before any route sees the request.
func (s *server) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Content-Type-Options", "nosniff")
		// xterm.js injects <style> elements, hence unsafe-inline for styles.
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; "+
			"style-src 'self' 'unsafe-inline'; img-src data:; font-src 'self'; connect-src 'self'; "+
			"base-uri 'none'; form-action 'none'; frame-ancestors 'none'")

		// Another name for this address means DNS rebinding.
		if !slices.Contains(s.hosts, r.Host) {
			refuse(w, r, http.StatusForbidden, "host not allowed")
			return
		}
		// Browsers leave Origin out of plain GETs but always send it on
		// WebSocket handshakes and on requests that change something, so
		// there its absence is a refusal too.
		origin := r.Header.Get("Origin")
		if (origin != "" || r.URL.Path == "/ws" || r.Method != http.MethodGet) && origin != "http://"+r.Host {
			refuse(w, r, http.StatusForbidden, "origin not allowed")
			return
		}
		// Trade the token in the printed URL for a cookie, and get it out of
		// the address bar.
		if r.URL.Path == "/" && same(r.URL.Query().Get("token"), s.token) {
			// Lax lets a link on the website open the console. Everything
			// but such a plain GET also needs the right Origin, see above.
			http.SetCookie(w, &http.Cookie{
				Name: s.name, Value: s.cookie, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode,
			})
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		bearer, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		cookie, err := r.Cookie(s.name)
		if !same(bearer, s.token) && (err != nil || !same(cookie.Value, s.cookie)) {
			refuse(w, r, http.StatusUnauthorized, "missing or wrong token; open the URL the agent printed")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// refuse logs the path only, never the query, which may hold a token.
func refuse(w http.ResponseWriter, r *http.Request, code int, reason string) {
	log.Printf("refused %s %q: %d %s", r.Method, r.URL.Path, code, reason)
	http.Error(w, reason, code)
}

func (s *server) getLabs(w http.ResponseWriter, r *http.Request) {
	labs, err := listLabs(r.Context(), s.backend)
	if err != nil {
		refuse(w, r, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, labList{Labs: labs})
}

func (s *server) getLab(w http.ResponseWriter, r *http.Request) {
	labs, err := listLabs(r.Context(), s.backend)
	if err != nil {
		refuse(w, r, http.StatusBadGateway, err.Error())
		return
	}
	i := slices.IndexFunc(labs, func(l lab) bool { return l.Name == r.PathValue("lab") })
	if i < 0 {
		refuse(w, r, http.StatusNotFound, "no such containerlab lab")
		return
	}
	writeJSON(w, labs[i])
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("write answer: %v", err)
	}
}

// watchLabs sends lab.state to every connection when changed fires.
func (s *server) watchLabs(changed <-chan struct{}) {
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-changed:
		}
		select {
		case <-s.ctx.Done():
			return
		case <-time.After(settleTime):
		}
		select { // covered by the refresh below
		case <-changed:
		default:
		}
		if err := s.refreshLabs(nil); err != nil && s.ctx.Err() == nil {
			log.Printf("refresh labs: %v", err)
		}
	}
}

// refreshLabs lists the labs and tells every connection if they changed.
// joining, if not nil, is added to the connections and told in any case.
func (s *server) refreshLabs(joining *conn) error {
	s.labsMu.Lock()
	defer s.labsMu.Unlock()
	ctx, cancel := context.WithTimeout(s.ctx, openLimit)
	defer cancel()
	labs, err := listLabs(ctx, s.backend)
	if err != nil {
		return err
	}
	if !reflect.DeepEqual(labs, s.labs) {
		s.labs = labs
		for c := range s.conns {
			c.send(newLabState(labs))
		}
	}
	if joining != nil {
		s.conns[joining] = true
		joining.send(newLabState(labs))
		for _, op := range s.operations {
			joining.send(op)
		}
	}
	return nil
}

func (s *server) leave(c *conn) {
	s.labsMu.Lock()
	defer s.labsMu.Unlock()
	delete(s.conns, c)
}

// conn is one WebSocket, which carries any number of terminal channels.
type conn struct {
	server *server
	ws     *websocket.Conn
	ctx    context.Context
	cancel context.CancelFunc
	out    chan any

	mu       sync.Mutex
	channels map[int]*attachment
}

func (s *server) serveSocket(w http.ResponseWriter, r *http.Request) {
	// guard has already required an exact Origin; Accept checks it again.
	ws, err := websocket.Accept(w, r, nil)
	if err != nil {
		log.Printf("websocket: %v", err)
		return
	}
	defer ws.CloseNow()
	ws.SetReadLimit(maxMessage)
	ctx, cancel := context.WithCancel(s.ctx)
	defer cancel()
	c := &conn{server: s, ws: ws, ctx: ctx, cancel: cancel, out: make(chan any, 64), channels: map[int]*attachment{}}
	go c.writeLoop()
	defer c.detachAll()
	defer s.leave(c)
	if err := s.refreshLabs(c); err != nil {
		log.Printf("list labs: %v", err)
		ws.Close(websocket.StatusInternalError, "cannot list labs")
		return
	}
	if err := c.readLoop(); s.ctx.Err() == nil && websocket.CloseStatus(err) == -1 {
		log.Printf("connection lost: %v", err)
	}
}

// send queues a message. It blocks while the browser is slow, which slows the
// program's output down in turn; writeLoop gives up on a browser that is stuck.
func (c *conn) send(msg any) {
	select {
	case c.out <- msg:
	case <-c.ctx.Done():
	}
}

func (c *conn) closeChannel(a *attachment, e ending) {
	c.mu.Lock()
	open := c.channels[a.channel] == a
	if open {
		delete(c.channels, a.channel)
	}
	c.mu.Unlock()
	if open {
		c.send(newTermClosed(a.channel, e))
	}
}

func (c *conn) detachAll() {
	c.cancel() // first, so that nothing blocks on sending to this connection
	c.mu.Lock()
	channels := c.channels
	c.channels = map[int]*attachment{}
	c.mu.Unlock()
	for _, a := range channels {
		if a.session != nil {
			a.session.detach(a)
		}
	}
}

func (c *conn) writeLoop() {
	defer c.cancel()
	ping := time.NewTicker(pingInterval)
	defer ping.Stop()
	for {
		var err error
		select {
		case <-c.ctx.Done():
			return
		case msg := <-c.out:
			var data []byte
			if data, err = json.Marshal(msg); err == nil {
				ctx, cancel := context.WithTimeout(c.ctx, writeLimit)
				err = c.ws.Write(ctx, websocket.MessageText, data)
				cancel()
			}
		case <-ping.C: // notices a browser that vanished without closing
			ctx, cancel := context.WithTimeout(c.ctx, writeLimit)
			err = c.ws.Ping(ctx)
			cancel()
		}
		if err != nil {
			return
		}
	}
}

func (c *conn) readLoop() error {
	for {
		_, data, err := c.ws.Read(c.ctx)
		if err != nil {
			return err
		}
		msg, err := decodeClient(data)
		if err == nil {
			err = c.handle(msg)
		}
		if err != nil {
			c.ws.Close(websocket.StatusPolicyViolation, "bad message")
			return fmt.Errorf("bad message: %w", err)
		}
	}
}

// handle returns an error only if the UI broke the protocol.
func (c *conn) handle(msg any) error {
	switch m := msg.(type) {
	case *termOpen:
		return c.open(m)
	case *termInput:
		if a := c.channel(m.Channel); a != nil {
			a.session.write(a, m.Data)
		}
	case *termResize:
		if a := c.channel(m.Channel); a != nil {
			a.session.resize(a, size{m.Cols, m.Rows})
		}
	case *termTakeover:
		if a := c.channel(m.Channel); a != nil {
			a.session.takeOver(a)
		}
	case *termClose:
		c.mu.Lock()
		a := c.channels[m.Channel]
		delete(c.channels, m.Channel)
		c.mu.Unlock()
		if a != nil {
			a.session.detach(a)
		}
	}
	return nil
}

// channel returns nil for a closed channel: the session may have ended while
// the message was on its way.
func (c *conn) channel(id int) *attachment {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.channels[id]
}

func (c *conn) open(m *termOpen) error {
	a := &attachment{sink: c, channel: m.Channel}
	c.mu.Lock()
	_, used := c.channels[m.Channel]
	if !used {
		c.channels[m.Channel] = a
	}
	c.mu.Unlock()
	if used {
		return fmt.Errorf("channel %d is already open", m.Channel)
	}
	err := c.server.sessions.open(c.ctx, sessionKey{m.Lab, m.Node}, a, size{m.Cols, m.Rows})
	if err != nil {
		log.Printf("term.open: %v", err)
		reason := reasonError
		if errors.Is(err, errRefused) {
			reason = reasonRefused
		}
		c.closeChannel(a, ending{reason: reason, message: err.Error()})
	}
	return nil
}
