package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/coder/websocket"
)

// fakeTerminal echoes its input. The input "exit" ends it with code 3.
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
func (f *fakeTerminal) Ending(context.Context) ending {
	code := 3
	return ending{reason: reasonExited, exitCode: &code, message: "exit"}
}
func (f *fakeTerminal) Close(context.Context) error {
	f.w.Close()
	close(f.closed)
	return nil
}

type fakeBackend struct {
	mu     sync.Mutex
	nodes  []nodeContainer
	opened []*fakeTerminal
}

func (f *fakeBackend) Nodes(context.Context) ([]nodeContainer, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.nodes), nil
}

func (f *fakeBackend) Open(context.Context, nodeContainer, size) (terminal, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	r, w := io.Pipe()
	t := &fakeTerminal{r: r, w: w, resized: make(chan size, 9), closed: make(chan struct{})}
	f.opened = append(f.opened, t)
	return t, nil
}

func (f *fakeBackend) Exec(_ context.Context, c nodeContainer, command string) (execResult, error) {
	return execResult{ExitCode: 4, Stdout: c.ID + " " + command, Stderr: "err"}, nil
}

func (f *fakeBackend) set(nodes ...nodeContainer) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.nodes = nodes
}

func (f *fakeBackend) terminals() []*fakeTerminal {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.opened)
}

func fakeNode(id, labName, name, state string) nodeContainer {
	return nodeContainer{ID: id, Image: "alpine:3.22", State: nodeState(state), Labels: map[string]string{
		labLabel: labName, nodeLabel: name, kindLabel: "linux",
	}}
}

type fixture struct {
	*httptest.Server
	s       *server
	b       *fakeBackend
	stop    context.CancelFunc
	changed chan struct{}
}

func start(t *testing.T, timeout time.Duration) *fixture {
	t.Helper()
	b := &fakeBackend{}
	b.set(fakeNode("1", "demo", "r1", "running"), fakeNode("2", "demo", "r2", "running"), fakeNode("3", "demo", "off", "exited"))
	ctx, cancel := context.WithCancel(context.Background())
	s := newServer(ctx, b, &labRunner{unavailable: "not in this test"}, timeout, "0")
	s.ui = fstest.MapFS{"index.html": {Data: []byte("page")}, "assets/app.js": {Data: []byte("script")}}
	srv := httptest.NewUnstartedServer(s.handler())
	s.hosts = []string{srv.Listener.Addr().String()}
	srv.Start()
	f := &fixture{srv, s, b, cancel, make(chan struct{}, 1)}
	go s.watchLabs(f.changed)
	t.Cleanup(func() { cancel(); s.sessions.closeAll(); srv.Close() })
	return f
}

// tab is a browser tab: one WebSocket.
type tab struct {
	t   *testing.T
	ws  *websocket.Conn
	ctx context.Context
}

type anyMessage struct {
	Type     string
	Channel  int
	Writable bool
	Cols     uint
	Rows     uint
	Data     []byte
	Replay   bool
	Reason   closeReason
	ExitCode *int
	Labs     []lab
	Lab      string
	Action   labAction
	State    operationState
	Output   string
}

func (f *fixture) tab(t *testing.T) *tab {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	t.Cleanup(cancel)
	ws, _, err := websocket.Dial(ctx, f.URL+"/ws", &websocket.DialOptions{HTTPHeader: http.Header{
		"Origin": {f.URL}, "Authorization": {"Bearer " + f.s.token},
	}})
	if err != nil {
		t.Fatal(err)
	}
	ws.SetReadLimit(-1)
	t.Cleanup(func() { ws.CloseNow() })
	b := &tab{t, ws, ctx}
	b.next("lab.state")
	return b
}

func (b *tab) send(msg any) {
	b.t.Helper()
	data, _ := json.Marshal(msg)
	if err := b.ws.Write(b.ctx, websocket.MessageText, data); err != nil {
		b.t.Fatal(err)
	}
}

func (b *tab) next(kind string) anyMessage {
	b.t.Helper()
	_, data, err := b.ws.Read(b.ctx)
	if err != nil {
		b.t.Fatalf("waiting for %s: %v", kind, err)
	}
	var m anyMessage
	if err := json.Unmarshal(data, &m); err != nil {
		b.t.Fatal(err)
	}
	if m.Type != kind {
		b.t.Fatalf("got %s, want %s", data, kind)
	}
	return m
}

func (b *tab) open(channel int, node string) {
	b.t.Helper()
	b.send(termOpen{"term.open", channel, "demo", node, 80, 24})
}

func (b *tab) typeText(channel int, text string) {
	b.t.Helper()
	b.send(termInput{"term.data", channel, []byte(text)})
}

func (b *tab) expect(channel int, text string, replay bool) {
	b.t.Helper()
	if m := b.next("term.data"); m.Channel != channel || string(m.Data) != text || m.Replay != replay {
		b.t.Fatalf("got channel %d %q replay=%v, want %d %q %v", m.Channel, m.Data, m.Replay, channel, text, replay)
	}
}

func (b *tab) expectStatus(channel int, writable bool, s size) {
	b.t.Helper()
	if m := b.next("term.status"); m.Channel != channel || m.Writable != writable || (size{m.Cols, m.Rows}) != s {
		b.t.Fatalf("status = %+v, want channel %d writable=%v %v", m, channel, writable, s)
	}
}

func wait[T any](t *testing.T, ch <-chan T, what string) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(5 * time.Second):
		t.Fatalf("timed out waiting for %s", what)
		panic("unreachable")
	}
}

var std = size{80, 24}

func TestEveryEndpointIsGuarded(t *testing.T) {
	f := start(t, time.Minute)
	good := func(r *http.Request) {
		r.Header.Set("Authorization", "Bearer "+f.s.token)
		r.Header.Set("Origin", f.URL)
	}
	cases := []struct {
		name   string
		change func(*http.Request)
		want   int
	}{
		{"no token", func(r *http.Request) { r.Header.Del("Authorization") }, 401},
		{"wrong token", func(r *http.Request) { r.Header.Set("Authorization", "Bearer nope") }, 401},
		{"empty token", func(r *http.Request) { r.Header.Set("Authorization", "Bearer ") }, 401},
		{"wrong cookie", func(r *http.Request) {
			r.Header.Del("Authorization")
			r.AddCookie(&http.Cookie{Name: f.s.name, Value: "nope"})
		}, 401},
		{"token as cookie", func(r *http.Request) {
			r.Header.Del("Authorization")
			r.AddCookie(&http.Cookie{Name: f.s.name, Value: f.s.token})
		}, 401},
		{"wrong origin", func(r *http.Request) { r.Header.Set("Origin", "http://evil.example") }, 403},
		{"null origin", func(r *http.Request) { r.Header.Set("Origin", "null") }, 403},
		{"wrong host", func(r *http.Request) { r.Host = "evil.example" }, 403},
		{"wrong host and origin that agree", func(r *http.Request) {
			r.Host = "evil.example"
			r.Header.Set("Origin", "http://evil.example")
		}, 403},
		{"all good", func(*http.Request) {}, 200},
	}
	for _, path := range []string{"/", "/assets/app.js", "/labs", "/labs/demo", "/ws"} {
		for _, c := range cases {
			req, _ := http.NewRequest("GET", f.URL+path, nil)
			good(req)
			if path == "/ws" {
				req.Header.Set("Connection", "Upgrade")
				req.Header.Set("Upgrade", "websocket")
				req.Header.Set("Sec-WebSocket-Version", "13")
				req.Header.Set("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ==")
				if c.want == 200 {
					c.want = 101
				}
			}
			c.change(req)
			res, err := http.DefaultTransport.RoundTrip(req)
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			if res.StatusCode != c.want {
				t.Errorf("%s, %s: %d, want %d", path, c.name, res.StatusCode, c.want)
			}
		}
	}
	// Without Origin only plain GETs pass.
	req, _ := http.NewRequest("GET", f.URL+"/ws", nil)
	req.Header.Set("Authorization", "Bearer "+f.s.token)
	if res, err := http.DefaultTransport.RoundTrip(req); err != nil || res.StatusCode != 403 {
		t.Errorf("/ws without origin: %v %v", res.StatusCode, err)
	}
}

func TestTokenIsTradedForCookie(t *testing.T) {
	f := start(t, time.Minute)
	jar, _ := cookiejar.New(nil)
	browser := &http.Client{Jar: jar}
	res, err := browser.Get(f.URL + "/?token=" + f.s.token)
	if err != nil || res.StatusCode != 200 || res.Request.URL.RawQuery != "" {
		t.Fatalf("landed on %v with %v, %v", res.Request.URL, res.Status, err)
	}
	if res, err = browser.Get(f.URL + "/labs"); err != nil || res.StatusCode != 200 {
		t.Errorf("/labs with the cookie: %v %v", res.Status, err)
	}
	// The token opens the page only; elsewhere it must not be in a URL.
	if res, err = http.Get(f.URL + "/labs?token=" + f.s.token); err != nil || res.StatusCode != 401 {
		t.Errorf("/labs?token=: %v %v", res.Status, err)
	}
}

func TestDiscovery(t *testing.T) {
	f := start(t, time.Minute)
	topo := filepath.Join(t.TempDir(), "topology.clab.yml")
	os.WriteFile(topo, []byte("topology:\n  links:\n    - endpoints: [\"a:eth1\", \"b:eth2\"]\n"), 0o600)
	a, b := fakeNode("1", "one", "a", "running"), fakeNode("2", "two", "b", "exited")
	a.Labels[topoLabel], b.Labels[topoLabel] = topo, "/nowhere/topology.clab.yml"
	a.Labels["graph-icon"], a.Labels["graph-posX"], a.Labels["graph-posY"] = "router", "10.5", "-20"
	b.Labels["graph-posX"] = "10"
	f.b.set(b, a)

	get := func(path string, into any) int {
		req, _ := http.NewRequest("GET", f.URL+path, nil)
		req.Header.Set("Authorization", "Bearer "+f.s.token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode == 200 {
			if err := json.NewDecoder(res.Body).Decode(into); err != nil {
				t.Fatal(err)
			}
		}
		return res.StatusCode
	}
	var all labList
	get("/labs", &all)
	if len(all.Labs) != 2 || all.Labs[0].Name != "one" {
		t.Fatalf("labs = %+v", all)
	}
	one, two := all.Labs[0], all.Labs[1]
	if n := one.Nodes[0]; n.Icon != "router" || n.Position == nil || *n.Position != (position{10.5, -20}) || n.Image != "alpine:3.22" {
		t.Errorf("node = %+v", n)
	}
	if len(one.Links) != 1 || one.LinksError != "" || one.Links[0].Endpoints != [2]endpoint{{"a", "eth1"}, {"b", "eth2"}} {
		t.Errorf("links = %+v %q", one.Links, one.LinksError)
	}
	if two.Nodes[0].Position != nil || two.Nodes[0].State != "exited" || len(two.Links) != 0 ||
		!strings.Contains(two.LinksError, "cannot read the topology file") {
		t.Errorf("lab two = %+v", two)
	}
	var single lab
	if code := get("/labs/two", &single); code != 200 || single.Name != "two" {
		t.Errorf("GET /labs/two = %d %+v", code, single)
	}
	if code := get("/labs/none", &single); code != 404 {
		t.Errorf("GET /labs/none = %d", code)
	}
}

func TestLabStateFollowsChanges(t *testing.T) {
	f := start(t, time.Minute)
	b := f.tab(t)
	f.b.set()
	f.changed <- struct{}{}
	if m := b.next("lab.state"); m.Labs == nil || len(m.Labs) != 0 {
		t.Errorf("labs = %v, want an empty list", m.Labs)
	}
	f.b.set(fakeNode("9", "new", "n", "running"))
	f.changed <- struct{}{}
	if m := b.next("lab.state"); len(m.Labs) != 1 || m.Labs[0].Name != "new" {
		t.Errorf("labs = %v", m.Labs)
	}
}

func TestSwitchingNodesKeepsSessionAndReplays(t *testing.T) {
	f := start(t, time.Minute)
	b := f.tab(t)
	b.open(1, "r1")
	b.expectStatus(1, true, std)
	b.typeText(1, "one")
	b.expect(1, "one", false)
	b.send(termClose{"term.close", 1})
	b.open(2, "r2")
	b.expectStatus(2, true, std)
	b.typeText(2, "two")
	b.expect(2, "two", false)
	b.send(termClose{"term.close", 2})
	b.open(1, "r1") // the channel number is free again
	b.expectStatus(1, true, std)
	b.expect(1, "one", true)
	b.typeText(1, "more")
	b.expect(1, "more", false)
	if n := len(f.b.terminals()); n != 2 {
		t.Errorf("%d terminals were started, want 2", n)
	}
}

func TestTwoTabsOnOneNode(t *testing.T) {
	f := start(t, time.Minute)
	first, second := f.tab(t), f.tab(t)
	first.open(1, "r1")
	first.expectStatus(1, true, std)
	first.typeText(1, "a")
	first.expect(1, "a", false)

	second.send(termOpen{"term.open", 7, "demo", "r1", 100, 50})
	second.expectStatus(7, false, std) // not 100x50
	second.expect(7, "a", true)
	second.typeText(7, "INTRUDER")
	second.send(termResize{"term.resize", 7, 100, 50})
	second.open(8, "r2") // answered, so the two above have been handled
	second.expectStatus(8, true, std)

	first.typeText(1, "b")
	first.expect(1, "b", false)
	second.expect(7, "b", false)
	first.send(termResize{"term.resize", 1, 90, 30})
	first.expectStatus(1, true, size{90, 30})
	second.expectStatus(7, false, size{90, 30})
	if got := wait(t, f.b.terminals()[0].resized, "resize"); got != (size{90, 30}) {
		t.Errorf("terminal resized to %v", got)
	}

	first.ws.CloseNow() // as when a tab is killed
	second.expectStatus(7, true, size{90, 30})
	second.typeText(7, "c")
	second.expect(7, "c", false)
}

func TestTakeover(t *testing.T) {
	f := start(t, time.Minute)
	first, second := f.tab(t), f.tab(t)
	first.open(1, "r1")
	first.expectStatus(1, true, std)
	second.open(2, "r1")
	second.expectStatus(2, false, std)

	second.send(termTakeover{"term.takeover", 2})
	first.expectStatus(1, false, std)
	second.expectStatus(2, true, std)
	first.typeText(1, "LATE")
	first.open(9, "r2") // answered, so the input above has been handled
	first.expectStatus(9, true, std)
	second.typeText(2, "mine")
	second.expect(2, "mine", false)
	first.expect(1, "mine", false)

	second.send(termTakeover{"term.takeover", 2}) // already has it: no answer
	second.send(termTakeover{"term.takeover", 5}) // no such channel: ignored
	second.ws.CloseNow()
	first.expectStatus(1, true, std)
}

func TestUnattendedSessionExpires(t *testing.T) {
	f := start(t, 100*time.Millisecond)
	b := f.tab(t)
	b.open(1, "r1")
	b.expectStatus(1, true, std)
	time.Sleep(300 * time.Millisecond) // attached, so it must not expire
	b.typeText(1, "x")
	b.expect(1, "x", false)
	b.ws.CloseNow()
	wait(t, f.b.terminals()[0].closed, "cleanup")

	b = f.tab(t)
	b.open(1, "r1")
	b.expectStatus(1, true, std)
	b.typeText(1, "new")
	b.expect(1, "new", false) // no replay of the old session
}

func TestRedeployedNodeGetsNewSession(t *testing.T) {
	f := start(t, time.Minute)
	b := f.tab(t)
	b.open(1, "r1")
	b.expectStatus(1, true, std)
	b.send(termClose{"term.close", 1})
	f.b.set(fakeNode("other", "demo", "r1", "running"))
	b.open(2, "r1")
	b.expectStatus(2, true, std)
	if n := len(f.b.terminals()); n != 2 {
		t.Errorf("%d terminals, want 2", n)
	}
}

func TestShellExit(t *testing.T) {
	f := start(t, time.Minute)
	b := f.tab(t)
	b.open(1, "r1")
	b.expectStatus(1, true, std)
	b.typeText(1, "exit")
	if m := b.next("term.closed"); m.Reason != reasonExited || m.ExitCode == nil || *m.ExitCode != 3 {
		t.Errorf("closed = %+v", m)
	}
	b.typeText(1, "late input is ignored")
	b.open(1, "r1")
	b.expectStatus(1, true, std)
}

func TestOpenRefusals(t *testing.T) {
	f := start(t, time.Minute)
	b := f.tab(t)
	for i, node := range []string{"not-a-lab-container", "off", ""} {
		b.open(i+1, node)
		if m := b.next("term.closed"); m.Reason != reasonRefused || m.Channel != i+1 {
			t.Errorf("%q: %+v", node, m)
		}
	}
	if n := len(f.b.terminals()); n != 0 {
		t.Errorf("%d terminals were started", n)
	}
}

func TestBadMessagesCloseTheConnection(t *testing.T) {
	for _, msg := range []string{
		`nonsense`, `{}`, `{"type":"term.nope","channel":1}`,
		`{"type":"term.close","channel":0}`,
		`{"type":"term.close","channel":1,"extra":true}`,
		`{"type":"term.open","channel":1,"lab":"demo","node":"r1","cols":0,"rows":24}`,
		`{"type":"term.resize","channel":1,"cols":80,"rows":1001}`,
	} {
		b := start(t, time.Minute).tab(t)
		b.ws.Write(b.ctx, websocket.MessageText, []byte(msg))
		if _, _, err := b.ws.Read(b.ctx); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
			t.Errorf("%s: %v", msg, err)
		}
	}
}

func TestShutdownEndsAttachedAndUnattendedSessions(t *testing.T) {
	f := start(t, time.Minute)
	b := f.tab(t)
	b.open(1, "r1")
	b.expectStatus(1, true, std)
	b.send(termClose{"term.close", 1})
	b.open(2, "r2")
	b.expectStatus(2, true, std)
	f.stop()
	f.s.sessions.closeAll()
	for _, term := range f.b.terminals() {
		select {
		case <-term.closed:
		default:
			t.Error("closeAll returned before a terminal was cleaned up")
		}
	}
}

func TestIsLabNode(t *testing.T) {
	for _, tt := range []struct {
		labels map[string]string
		want   bool
	}{
		{nil, false},
		{map[string]string{labLabel: "lab"}, false},
		{map[string]string{nodeLabel: "r1"}, false},
		{map[string]string{labLabel: "lab", nodeLabel: "r1"}, true},
	} {
		if got := isLabNode(tt.labels); got != tt.want {
			t.Errorf("isLabNode(%v) = %v", tt.labels, got)
		}
	}
}

func TestRing(t *testing.T) {
	r := ring{limit: 10}
	r.write([]byte("0123\n56789"))
	if got := string(r.replay()); got != "0123\n56789" {
		t.Errorf("nothing dropped yet: %q", got)
	}
	r.write([]byte("ab"))
	if got := string(r.replay()); got != "56789ab" {
		t.Errorf("must start after a line break: %q", got)
	}
	for range 100 {
		r.write([]byte("xyz\n"))
	}
	if got := string(r.replay()); got != "xyz\nxyz\n" || len(r.buf) > 20 {
		t.Errorf("replay %q, buffer %d", got, len(r.buf))
	}
}

func TestParseLinks(t *testing.T) {
	links, err := parseLinks([]byte(`
topology:
  links:
    - endpoints: ["r1:eth1", "r2:eth1"]
    - type: veth
      endpoints:
        - node: r1
          interface: eth2
        - {node: r3, interface: eth1}
    - type: mgmt-net
      endpoint: {node: r1, interface: eth9}
`))
	want := []link{
		{[2]endpoint{{"r1", "eth1"}, {"r2", "eth1"}}},
		{[2]endpoint{{"r1", "eth2"}, {"r3", "eth1"}}},
	}
	if !slices.Equal(links, want) || err == nil || !strings.Contains(err.Error(), "1 links") {
		t.Errorf("links = %v, err = %v", links, err)
	}
	if _, err := parseLinks([]byte("topology: [")); err == nil {
		t.Error("broken YAML was accepted")
	}
	if _, err := readLinks(os.TempDir()); err == nil || !strings.Contains(err.Error(), "not a regular file") {
		t.Errorf("directory: %v", err)
	}
}

func TestStaleMarkers(t *testing.T) {
	const dead, live, session = "00000000000000aa", "00000000000000bb", "0123456789abcdef"
	stale := sessionEnv + "=" + dead + "." + session
	listing := stale + "\r\n" +
		sessionEnv + "=" + live + "." + session + "\n" +
		sessionEnv + "=" + session + session + "\n" + // phase 0
		sessionEnv + "=" + dead + "." + session + " extra\n"
	got := staleMarkers(listing, func(id string) bool { return id == live })
	if !slices.Equal(got, []string{stale}) {
		t.Errorf("stale = %q", got)
	}
}

func TestShellFor(t *testing.T) {
	for image, want := range map[string]string{
		"frrouting/frr:v8.4.1":         "vtysh",
		"quay.io/frrouting/frr:10.2.1": "vtysh",
		"localhost:5000/frr":           "vtysh",
		"alpine:3.22":                  "sh",
		"frrouting/other":              "sh",
		"alpine@sha256:abc":            "sh",
	} {
		if got := shellFor(image)[0]; got != want {
			t.Errorf("%s: %s, want %s", image, got, want)
		}
	}
}
