package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func bundle(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for name, text := range files {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		io.WriteString(f, text)
	}
	w.Close()
	return buf.Bytes()
}

// fakeClab prints its arguments in colour. A file called "fail" beside the
// topology makes it fail, and one called "wait" makes it wait.
const fakeClab = `#!/bin/sh
printf '\033[32mran\033[0m %s\n' "$*"
for last; do :; done
d=$(dirname "$last")
while [ -e "$d/wait" ]; do sleep 0.02; done
[ ! -e "$d/fail" ]
`

func startWithRunner(t *testing.T) *fixture {
	t.Helper()
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/units/unit-a/lab":
			w.Write(bundle(t, map[string]string{
				"unit-a/topology.clab.yml":   "name: unit-a\n",
				"unit-a/configs/r1/frr.conf": "original",
				"unit-a/tasks.yaml":          "objectives:\n  - id: one\n    check: {node: r1, assert: {equals: 300}}\n",
			}))
		case "/api/units/other-name/lab":
			w.Write(bundle(t, map[string]string{"other-name/topology.clab.yml": "name: unit-a\n"}))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(site.Close)
	dir := t.TempDir()
	clab := filepath.Join(t.TempDir(), "containerlab")
	if err := os.WriteFile(clab, []byte(fakeClab), 0o755); err != nil {
		t.Fatal(err)
	}
	f := start(t, time.Minute)
	f.s.runner = &labRunner{dir: dir, site: site.URL, clab: clab}
	t.Cleanup(func() { f.stop(); f.s.background.Wait() })
	return f
}

func (f *fixture) call(t *testing.T, method, path, body string) (int, string) {
	t.Helper()
	req, _ := http.NewRequest(method, f.URL+path, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+f.s.token)
	req.Header.Set("Origin", f.URL)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	text, _ := io.ReadAll(res.Body)
	return res.StatusCode, strings.TrimSpace(string(text))
}

func (f *fixture) want(t *testing.T, method, path, body string, code int, text string) {
	t.Helper()
	if got, answer := f.call(t, method, path, body); got != code || !strings.Contains(answer, text) {
		t.Errorf("%s %s %s = %d %q, want %d with %q", method, path, body, got, answer, code, text)
	}
}

// finished waits for the end of an operation.
func (b *tab) finished() anyMessage {
	b.t.Helper()
	for {
		if m := b.any(); m.Type == "lab.operation" && m.State != operationRunning {
			return m
		}
	}
}

func (b *tab) any() anyMessage {
	b.t.Helper()
	_, data, err := b.ws.Read(b.ctx)
	if err != nil {
		b.t.Fatal(err)
	}
	var m anyMessage
	if err := json.Unmarshal(data, &m); err != nil {
		b.t.Fatal(err)
	}
	return m
}

func TestDeployKeepsTheLearnersFiles(t *testing.T) {
	f := startWithRunner(t)
	b := f.tab(t)
	conf := filepath.Join(f.s.runner.dir, "unit-a", "configs", "r1", "frr.conf")
	read := func() string { data, _ := os.ReadFile(conf); return string(data) }

	f.want(t, "GET", "/units/unit-a", "", 200, `"saved":false`)
	f.want(t, "POST", "/labs", `{"unit":"unit-a","fresh":false}`, 202, "")
	m := b.finished()
	if m.State != operationSucceeded || m.Lab != "unit-a" || m.Action != actionDeploy ||
		!strings.Contains(m.Output, "\nran deploy --reconfigure --topo "+f.s.runner.topology("unit-a")) {
		t.Errorf("operation = %+v", m)
	}
	f.want(t, "GET", "/units/unit-a", "", 200, `"saved":true`)

	os.WriteFile(conf, []byte("my work"), 0o644)
	f.want(t, "POST", "/labs", `{"unit":"unit-a","fresh":false}`, 202, "")
	if b.finished(); read() != "my work" {
		t.Errorf("deploy changed the file to %q", read())
	}
	f.want(t, "POST", "/labs", `{"unit":"unit-a","fresh":true}`, 202, "")
	if b.finished(); read() != "original" {
		t.Errorf("fresh deploy left %q", read())
	}
	old, _ := filepath.Glob(filepath.Join(f.s.runner.dir, "unit-a.old-*", "configs", "r1", "frr.conf"))
	if len(old) != 1 {
		t.Fatalf("moved files: %v", old)
	}
	if data, _ := os.ReadFile(old[0]); string(data) != "my work" {
		t.Errorf("the learner's file became %q", data)
	}
	if left, _ := filepath.Glob(filepath.Join(f.s.runner.dir, ".*")); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
}

func TestDeployFailures(t *testing.T) {
	f := startWithRunner(t)
	b := f.tab(t)
	for unit, why := range map[string]string{"missing": "has no lab called missing", "other-name": `is called "unit-a"`} {
		f.want(t, "POST", "/labs", `{"unit":"`+unit+`","fresh":false}`, 202, "")
		if m := b.finished(); m.State != operationFailed || !strings.Contains(m.Output, why) {
			t.Errorf("%s: %+v", unit, m)
		}
		if f.s.runner.saved(unit) {
			t.Errorf("%s was saved", unit)
		}
	}
	// A folder that is not ours is not touched.
	os.Mkdir(filepath.Join(f.s.runner.dir, "unit-a"), 0o755)
	f.want(t, "POST", "/labs", `{"unit":"unit-a","fresh":false}`, 202, "")
	if m := b.finished(); m.State != operationFailed || !strings.Contains(m.Output, "move it away") {
		t.Errorf("operation = %+v", m)
	}
	for _, body := range []string{`{"unit":"../x"}`, `{"unit":""}`, `{"unit":"a/b"}`, `{"unit":"-a"}`, `{"unit":"a","x":1}`, `nonsense`} {
		f.want(t, "POST", "/labs", body, 400, "")
	}
	f.want(t, "GET", "/units/..%2Fx", "", 400, "")
	f.want(t, "POST", "/labs", `{"unit":"demo"}`, 409, "already running")
	f.want(t, "DELETE", "/labs/none", "", 404, "")
	f.s.runner.unavailable = "no privileges"
	f.want(t, "POST", "/labs", `{"unit":"unit-a"}`, 501, "no privileges")
	f.want(t, "DELETE", "/labs/demo", "", 501, "no privileges")
	f.want(t, "GET", "/units/unit-a", "", 200, `"deployError":"no privileges"`)
}

func TestFailedDeployCanBeRepeated(t *testing.T) {
	f := startWithRunner(t)
	b := f.tab(t)
	dir := filepath.Join(f.s.runner.dir, "demo")
	os.Mkdir(dir, 0o755)
	os.WriteFile(filepath.Join(dir, topologyFile), []byte("name: demo\n"), 0o644)
	os.WriteFile(filepath.Join(dir, "fail"), nil, 0o644)
	nodes, _ := f.b.Nodes(t.Context())
	f.b.set()
	f.want(t, "POST", "/labs", `{"unit":"demo"}`, 202, "")
	if m := b.finished(); m.State != operationFailed || !strings.Contains(m.Output, "exit status 1") {
		t.Errorf("operation = %+v", m)
	}
	f.b.set(nodes...) // it got as far as starting nodes
	os.Remove(filepath.Join(dir, "fail"))
	f.want(t, "POST", "/labs", `{"unit":"demo"}`, 202, "")
	if m := b.finished(); m.State != operationSucceeded {
		t.Errorf("operation = %+v", m)
	}
	f.want(t, "POST", "/labs", `{"unit":"demo"}`, 409, "already running")
}

func TestDestroyAndOneOperationAtATime(t *testing.T) {
	f := startWithRunner(t)
	dir := t.TempDir()
	topo := filepath.Join(dir, "mine.yml")
	n := fakeNode("1", "demo", "r1", "running")
	n.Labels[topoLabel] = topo
	f.b.set(n)
	hold := filepath.Join(dir, "wait")
	os.WriteFile(hold, nil, 0o644)
	f.want(t, "DELETE", "/labs/demo", "", 202, "")
	f.want(t, "DELETE", "/labs/demo", "", 409, "another lab")
	f.want(t, "POST", "/labs", `{"unit":"unit-a"}`, 409, "another lab")

	late := f.tab(t) // is told about the running operation
	if m := late.next("lab.operation"); m.State != operationRunning || m.Lab != "demo" || m.Action != actionDestroy {
		t.Errorf("operation = %+v", m)
	}
	f.b.set()
	os.Remove(hold)
	// The new list of labs comes before the outcome.
	labsGone := false
	m := late.any()
	for ; m.Type != "lab.operation" || m.State == operationRunning; m = late.any() {
		labsGone = labsGone || m.Type == "lab.state" && len(m.Labs) == 0
	}
	if !labsGone {
		t.Error("the outcome came before the new list of labs")
	}
	if m.State != operationSucceeded || m.Output != "ran destroy --topo "+topo+"\n" {
		t.Errorf("operation = %+v", m)
	}
}

func TestTasksAndExec(t *testing.T) {
	f := startWithRunner(t)
	dir := t.TempDir()
	n := fakeNode("7", "demo", "r1", "running")
	n.Labels[topoLabel] = filepath.Join(dir, topologyFile)
	f.b.set(n, fakeNode("8", "demo", "off", "exited"), fakeNode("9", "bare", "x", "running"))
	f.want(t, "GET", "/labs/bare/tasks", "", 200, `{"objectives":[]}`)
	f.want(t, "GET", "/labs/demo/tasks", "", 200, `{"objectives":[]}`)
	f.want(t, "GET", "/labs/none/tasks", "", 404, "")
	os.WriteFile(filepath.Join(dir, tasksFile), []byte("objectives:\n  - id: one\n    check: {assert: {equals: 300}}\n"), 0o644)
	f.want(t, "GET", "/labs/demo/tasks", "", 200, `{"objectives":[{"check":{"assert":{"equals":300}},"id":"one"}]}`)
	os.WriteFile(filepath.Join(dir, tasksFile), []byte("objectives: ["), 0o644)
	f.want(t, "GET", "/labs/demo/tasks", "", 502, "tasks.yaml")

	f.want(t, "POST", "/labs/demo/nodes/r1/exec", `{"command":"ls | wc"}`, 200, `{"exitCode":4,"stdout":"7 ls | wc","stderr":"err"}`)
	f.want(t, "POST", "/labs/demo/nodes/off/exec", `{"command":"ls"}`, 404, "")
	f.want(t, "POST", "/labs/demo/nodes/none/exec", `{"command":"ls"}`, 404, "")
	f.want(t, "POST", "/labs/demo/nodes/r1/exec", `{"command":"`+strings.Repeat("x", maxRequest)+`"}`, 400, "")
}

func TestChangesNeedTheRightOrigin(t *testing.T) {
	f := startWithRunner(t)
	for _, r := range [][3]string{
		{"POST", "/labs", `{"unit":"unit-a"}`},
		{"DELETE", "/labs/demo", ""},
		{"POST", "/labs/demo/nodes/r1/exec", `{"command":"ls"}`},
	} {
		for _, origin := range []string{"", "null", "https://networkninjas.app"} {
			for _, authorized := range []bool{true, false} {
				req, _ := http.NewRequest(r[0], f.URL+r[1], strings.NewReader(r[2]))
				want := http.StatusForbidden
				if origin != "" {
					req.Header.Set("Origin", origin)
				}
				if authorized {
					req.AddCookie(&http.Cookie{Name: f.s.name, Value: f.s.cookie})
				} else if origin == "null" { // the right origin does not replace the token
					req.Header.Set("Origin", f.URL)
					want = http.StatusUnauthorized
				}
				res, err := http.DefaultClient.Do(req)
				if err != nil {
					t.Fatal(err)
				}
				res.Body.Close()
				if res.StatusCode != want {
					t.Errorf("%s %s from %q = %d, want %d", r[0], r[1], origin, res.StatusCode, want)
				}
			}
		}
	}
}

func TestUnpackRefusesOddEntries(t *testing.T) {
	for _, name := range []string{"../evil", "u/../../evil", "/etc/evil", "other/file", "u/a/../b", "u//b", `u/`} {
		dir := t.TempDir()
		err := unpack(bundle(t, map[string]string{name: "x"}), "u", dir)
		if files, _ := os.ReadDir(dir); len(files) != 0 || err == nil && name != "u/" {
			t.Errorf("%q: %v, files %v", name, err, files)
		}
	}
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	h := &zip.FileHeader{Name: "u/link"}
	h.SetMode(os.ModeSymlink | 0o777)
	f, _ := w.CreateHeader(h)
	io.WriteString(f, "/etc/passwd")
	w.Close()
	if err := unpack(buf.Bytes(), "u", t.TempDir()); err == nil {
		t.Error("a symlink was accepted")
	}
	big := bundle(t, map[string]string{"u/a": strings.Repeat("x", maxBundle), "u/b": "x"})
	if err := unpack(big, "u", t.TempDir()); err == nil {
		t.Error("a bundle that unpacks to too much was accepted")
	}
}

func TestIsMounted(t *testing.T) {
	const info = "1 0 0:1 / / rw - overlay overlay rw\n2 1 0:2 /x /home/me/my\\040labs rw - ext4 /dev/sda rw\n"
	for dir, want := range map[string]bool{"/home/me/my labs": true, "/home/me/my labs/sub": true, "/home/me/my labsX": false, "/work": false, "/": false} {
		if got := isMounted(dir, info); got != want {
			t.Errorf("isMounted(%q) = %v", dir, got)
		}
	}
}
