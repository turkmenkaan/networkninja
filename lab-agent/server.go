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
	"io"
	"log"
	"net/http"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/coder/websocket"
)

//go:embed static
var staticFiles embed.FS

const (
	maxDimension = 1000
	maxMessage   = 1 << 20 // one browser frame; bounds a single paste
	cleanupLimit = 10 * time.Second
	writeLimit   = 10 * time.Second
	pingInterval = 30 * time.Second
)

type server struct {
	backend   backend
	container string
	token     string
	hosts     []string // accepted Host values, e.g. 127.0.0.1:7690
	// ctx ends every session when the agent stops.
	ctx      context.Context
	sessions sync.WaitGroup
}

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b) // never returns an error since Go 1.24
	return hex.EncodeToString(b)
}

func (s *server) handler() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /{$}", s.requireToken(http.HandlerFunc(s.page)))
	mux.Handle("GET /ws", s.requireToken(http.HandlerFunc(s.terminal)))
	// Only xterm.js and the page's own script and styles: nothing secret.
	mux.Handle("GET /static/", http.FileServerFS(staticFiles))
	return s.guard(mux)
}

// guard rejects requests addressed to another name (DNS rebinding) or sent by
// a page of another origin, before any route sees them.
func (s *server) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("Referrer-Policy", "no-referrer") // the page URL holds the token
		h.Set("X-Content-Type-Options", "nosniff")
		// xterm.js injects <style> elements, hence unsafe-inline for styles.
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; "+
			"style-src 'self' 'unsafe-inline'; img-src data:; connect-src 'self'; "+
			"base-uri 'none'; form-action 'none'; frame-ancestors 'none'")

		if !slices.Contains(s.hosts, r.Host) {
			refuse(w, r, http.StatusForbidden, "host not allowed")
			return
		}
		// Browsers leave Origin out of plain page loads but always send it on
		// WebSocket handshakes, so there its absence is a refusal too.
		origin := r.Header.Get("Origin")
		if (origin != "" || r.URL.Path == "/ws") && origin != "http://"+r.Host {
			refuse(w, r, http.StatusForbidden, "origin not allowed")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *server) requireToken(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := r.URL.Query().Get("token")
		if subtle.ConstantTimeCompare([]byte(got), []byte(s.token)) != 1 {
			refuse(w, r, http.StatusUnauthorized, "missing or wrong token")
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

func (s *server) page(w http.ResponseWriter, r *http.Request) {
	http.ServeFileFS(w, r, staticFiles, "static/index.html")
}

func parseSize(cols, rows string) (size, error) {
	c, err1 := strconv.ParseUint(cols, 10, 16)
	r, err2 := strconv.ParseUint(rows, 10, 16)
	s := size{Cols: uint(c), Rows: uint(r)}
	if err1 != nil || err2 != nil || !s.valid() {
		return size{}, fmt.Errorf("bad terminal size %q x %q", cols, rows)
	}
	return s, nil
}

func (s size) valid() bool {
	return s.Cols > 0 && s.Rows > 0 && s.Cols <= maxDimension && s.Rows <= maxDimension
}

func (s *server) terminal(w http.ResponseWriter, r *http.Request) {
	s.sessions.Add(1)
	defer s.sessions.Done()

	initial, err := parseSize(r.URL.Query().Get("cols"), r.URL.Query().Get("rows"))
	if err != nil {
		refuse(w, r, http.StatusBadRequest, err.Error())
		return
	}
	// Checked per connection, not only at startup: the lab may have been
	// redeployed. The exec then uses the ID, so the name cannot be swapped.
	id, err := s.backend.Resolve(r.Context(), s.container)
	if errors.Is(err, errNotLabNode) {
		refuse(w, r, http.StatusForbidden, err.Error())
		return
	} else if err != nil {
		refuse(w, r, http.StatusBadGateway, err.Error())
		return
	}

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
	term, err := s.backend.Open(ctx, id, initial)
	if err != nil {
		log.Printf("open terminal: %v", err)
		ws.Close(websocket.StatusInternalError, "could not open terminal")
		return
	}
	log.Printf("session opened on %s (%dx%d)", s.container, initial.Cols, initial.Rows)

	reason := bridge(ctx, ws, term)

	// ctx may be over already, and cleanup must still run.
	cleanupCtx, stop := context.WithTimeout(context.Background(), cleanupLimit)
	defer stop()
	if err := term.Close(cleanupCtx); err != nil {
		log.Printf("cleanup: %v", err)
	}
	log.Printf("session closed: %v", reason)
}

// bridge copies between the socket and the terminal until either side ends,
// and returns why it stopped.
func bridge(ctx context.Context, ws *websocket.Conn, term terminal) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	done := make(chan error, 3)
	go func() { done <- fromBrowser(ctx, ws, term) }()
	go func() { done <- toBrowser(ctx, ws, term) }()
	go func() { done <- keepAlive(ctx, ws) }()
	return <-done
}

func fromBrowser(ctx context.Context, ws *websocket.Conn, term terminal) error {
	for {
		kind, data, err := ws.Read(ctx)
		if err != nil {
			return fmt.Errorf("browser: %w", err)
		}
		if kind == websocket.MessageBinary {
			if _, err := term.Write(data); err != nil {
				return fmt.Errorf("terminal write: %w", err)
			}
			continue
		}
		var msg struct {
			Type       string
			Cols, Rows uint
		}
		next := size{}
		err = json.Unmarshal(data, &msg)
		if err == nil {
			next = size{Cols: msg.Cols, Rows: msg.Rows}
		}
		if err != nil || msg.Type != "resize" || !next.valid() {
			ws.Close(websocket.StatusPolicyViolation, "bad control message")
			return errors.New("bad control message")
		}
		// Not fatal: a resize can race with the shell exiting.
		if err := term.Resize(ctx, next); err != nil {
			log.Printf("resize: %v", err)
		}
	}
}

func toBrowser(ctx context.Context, ws *websocket.Conn, term terminal) error {
	buf := make([]byte, 32*1024)
	for {
		n, err := term.Read(buf)
		if n > 0 {
			if werr := write(ctx, ws, websocket.MessageBinary, buf[:n]); werr != nil {
				return fmt.Errorf("browser write: %w", werr)
			}
		}
		if errors.Is(err, io.EOF) {
			return sendExit(ctx, ws, term)
		}
		if err != nil {
			return fmt.Errorf("terminal read: %w", err)
		}
	}
}

func sendExit(ctx context.Context, ws *websocket.Conn, term terminal) error {
	code, err := term.ExitCode(ctx)
	if err != nil {
		return fmt.Errorf("terminal ended, exit code unknown: %w", err)
	}
	msg, _ := json.Marshal(map[string]any{"type": "exit", "code": code})
	if err := write(ctx, ws, websocket.MessageText, msg); err != nil {
		return err
	}
	ws.Close(websocket.StatusNormalClosure, "session ended")
	return fmt.Errorf("shell exited with code %d", code)
}

func write(ctx context.Context, ws *websocket.Conn, kind websocket.MessageType, data []byte) error {
	ctx, cancel := context.WithTimeout(ctx, writeLimit)
	defer cancel()
	return ws.Write(ctx, kind, data)
}

// keepAlive notices a browser that vanished without closing the socket.
func keepAlive(ctx context.Context, ws *websocket.Conn) error {
	tick := time.NewTicker(pingInterval)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-tick.C:
			pingCtx, cancel := context.WithTimeout(ctx, writeLimit)
			err := ws.Ping(pingCtx)
			cancel()
			if err != nil {
				return fmt.Errorf("ping: %w", err)
			}
		}
	}
}
