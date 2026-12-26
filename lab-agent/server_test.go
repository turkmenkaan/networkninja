package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// fakeTerminal echoes input; its output ends when it is closed or gets "exit".
type fakeTerminal struct {
	r       *io.PipeReader
	w       *io.PipeWriter
	resized chan size
	closed  chan struct{}
}

func (f *fakeTerminal) Read(p []byte) (int, error) { return f.r.Read(p) }
func (f *fakeTerminal) Write(p []byte) (int, error) {
	if string(p) == "exit" {
		return len(p), f.w.Close()
	}
	return f.w.Write(p)
}
func (f *fakeTerminal) Resize(_ context.Context, s size) error { f.resized <- s; return nil }
func (f *fakeTerminal) ExitCode(context.Context) (int, error)  { return 3, nil }
func (f *fakeTerminal) Close(context.Context) error {
	f.w.Close()
	close(f.closed)
	return nil
}

type fakeBackend struct {
	term       *fakeTerminal
	resolveErr error
	opened     chan size
}

func (f *fakeBackend) Resolve(context.Context, string) (string, error) { return "id", f.resolveErr }
func (f *fakeBackend) Open(_ context.Context, _ string, s size) (terminal, error) {
	f.opened <- s
	return f.term, nil
}

const testToken = "secret"

func start(t *testing.T, resolveErr error) (*httptest.Server, *fakeBackend, context.CancelFunc) {
	t.Helper()
	r, w := io.Pipe()
	b := &fakeBackend{
		term:       &fakeTerminal{r: r, w: w, resized: make(chan size, 1), closed: make(chan struct{})},
		resolveErr: resolveErr,
		opened:     make(chan size, 1),
	}
	ctx, cancel := context.WithCancel(context.Background())
	s := &server{backend: b, container: "node", token: testToken, ctx: ctx}
	srv := httptest.NewUnstartedServer(s.handler())
	s.hosts = []string{srv.Listener.Addr().String()}
	srv.Start()
	t.Cleanup(func() { cancel(); srv.Close() })
	return srv, b, cancel
}

func dial(t *testing.T, srv *httptest.Server) (*websocket.Conn, context.Context) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	t.Cleanup(cancel)
	ws, _, err := websocket.Dial(ctx, srv.URL+"/ws?cols=80&rows=24&token="+testToken,
		&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {srv.URL}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ws.CloseNow() })
	return ws, ctx
}

func receive[T any](t *testing.T, ch <-chan T, what string) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(5 * time.Second):
		t.Fatalf("timed out waiting for %s", what)
		panic("unreachable")
	}
}

func TestRequestChecks(t *testing.T) {
	const ok = "?cols=80&rows=24&token=" + testToken
	tests := []struct {
		name, path, host, origin string
		want                     int
	}{
		{"page", "/" + ok, "", "", 200},
		{"page without token", "/", "", "", 401},
		{"page with wrong token", "/?token=nope", "", "", 401},
		{"page with wrong host", "/" + ok, "evil.example", "", 403},
		{"page with wrong origin", "/" + ok, "", "http://evil.example", 403},
		{"static asset", "/static/app.js", "", "", 200},
		{"static asset with wrong host", "/static/app.js", "evil.example", "", 403},
		{"ws without token", "/ws?cols=80&rows=24", "", "self", 401},
		{"ws with wrong host", "/ws" + ok, "evil.example", "self", 403},
		{"ws with matching but foreign host and origin", "/ws" + ok, "evil.example", "http://evil.example", 403},
		{"ws with wrong origin", "/ws" + ok, "", "http://evil.example", 403},
		{"ws with null origin", "/ws" + ok, "", "null", 403},
		{"ws without origin", "/ws" + ok, "", "", 403},
		{"ws with bad size", "/ws?cols=0&rows=24&token=" + testToken, "", "self", 400},
		{"ws all good", "/ws" + ok, "", "self", 101},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv, b, _ := start(t, nil)
			req, _ := http.NewRequest("GET", srv.URL+tt.path, nil)
			if tt.host != "" {
				req.Host = tt.host
			}
			if tt.origin == "self" {
				tt.origin = srv.URL
			}
			if tt.origin != "" {
				req.Header.Set("Origin", tt.origin)
			}
			if strings.HasPrefix(tt.path, "/ws") {
				req.Header.Set("Connection", "Upgrade")
				req.Header.Set("Upgrade", "websocket")
				req.Header.Set("Sec-WebSocket-Version", "13")
				req.Header.Set("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ==")
			}
			res, err := http.DefaultTransport.RoundTrip(req)
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			if res.StatusCode != tt.want {
				t.Errorf("status = %d, want %d", res.StatusCode, tt.want)
			}
			if tt.want != 101 && len(b.opened) != 0 {
				t.Error("a refused request opened a terminal")
			}
		})
	}
}

func TestNonLabContainerRefused(t *testing.T) {
	srv, b, _ := start(t, errNotLabNode)
	_, res, err := websocket.Dial(context.Background(), srv.URL+"/ws?cols=80&rows=24&token="+testToken,
		&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {srv.URL}}})
	if err == nil || res == nil || res.StatusCode != http.StatusForbidden {
		t.Fatalf("got %v, %v; want 403", res, err)
	}
	if len(b.opened) != 0 {
		t.Error("terminal was opened")
	}
}

func TestIsLabNode(t *testing.T) {
	for _, tt := range []struct {
		labels map[string]string
		want   bool
	}{
		{nil, false},
		{map[string]string{"app": "db"}, false},
		{map[string]string{labLabel: "lab"}, false},
		{map[string]string{labLabel: "lab", nodeLabel: "r1"}, true},
	} {
		if got := isLabNode(tt.labels); got != tt.want {
			t.Errorf("isLabNode(%v) = %v", tt.labels, got)
		}
	}
}

func TestSessionEchoResizeAndCleanup(t *testing.T) {
	srv, b, _ := start(t, nil)
	ws, ctx := dial(t, srv)
	if got := receive(t, b.opened, "open"); got != (size{80, 24}) {
		t.Errorf("initial size = %v", got)
	}
	ws.Write(ctx, websocket.MessageBinary, []byte("hello"))
	if kind, data, err := ws.Read(ctx); err != nil || kind != websocket.MessageBinary || string(data) != "hello" {
		t.Fatalf("read = %v %q %v", kind, data, err)
	}
	ws.Write(ctx, websocket.MessageText, []byte(`{"type":"resize","cols":120,"rows":40}`))
	if got := receive(t, b.term.resized, "resize"); got != (size{120, 40}) {
		t.Errorf("resize = %v", got)
	}
	ws.CloseNow() // as when a tab is killed
	receive(t, b.term.closed, "cleanup")
}

func TestShellExitReported(t *testing.T) {
	srv, b, _ := start(t, nil)
	ws, ctx := dial(t, srv)
	ws.Write(ctx, websocket.MessageBinary, []byte("exit"))
	if _, data, err := ws.Read(ctx); err != nil || string(data) != `{"code":3,"type":"exit"}` {
		t.Fatalf("read = %q %v", data, err)
	}
	if _, _, err := ws.Read(ctx); websocket.CloseStatus(err) != websocket.StatusNormalClosure {
		t.Errorf("close = %v", err)
	}
	receive(t, b.term.closed, "cleanup")
}

func TestAgentShutdownEndsSessions(t *testing.T) {
	srv, b, cancel := start(t, nil)
	dial(t, srv)
	receive(t, b.opened, "open")
	cancel()
	receive(t, b.term.closed, "cleanup")
}

func TestBadControlMessageClosesSession(t *testing.T) {
	srv, b, _ := start(t, nil)
	ws, ctx := dial(t, srv)
	ws.Write(ctx, websocket.MessageText, []byte(`{"type":"resize","cols":0,"rows":40}`))
	if _, _, err := ws.Read(ctx); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Errorf("close = %v", err)
	}
	receive(t, b.term.closed, "cleanup")
}
