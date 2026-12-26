package main

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"go.yaml.in/yaml/v3"
)

const (
	topologyFile = "topology.clab.yml"
	tasksFile    = "tasks.yaml"

	maxBundle     = 10 << 20 // download, and again unpacked
	downloadLimit = time.Minute
	runLimit      = 15 * time.Minute // a first deploy pulls images
)

var unitPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

func validUnit(id string) bool { return len(id) <= 100 && unitPattern.MatchString(id) }

// labRunner deploys units of the website with containerlab. Their files go to
// <dir>/<unit>, where the learner can edit them, and stay there.
type labRunner struct {
	dir  string // must be the same path on the Docker host, for bind mounts
	site string // origin of the website, the only place labs come from
	clab string // the containerlab program
	// unavailable says why this agent cannot deploy or destroy, if it cannot.
	unavailable string
}

func newLabRunner(site string) *labRunner {
	r := &labRunner{site: strings.TrimSuffix(site, "/"), clab: "containerlab"}
	r.dir, r.unavailable = labsDir()
	if r.unavailable == "" {
		r.unavailable = missingPrivileges()
	}
	if _, err := exec.LookPath(r.clab); err != nil && r.unavailable == "" {
		r.unavailable = "containerlab is not installed where the agent runs"
	}
	return r
}

func labsDir() (dir, problem string) {
	dir, err := os.Getwd()
	if err != nil {
		return "", err.Error()
	}
	mounts, err := os.ReadFile("/proc/self/mountinfo")
	if err != nil {
		return dir, "" // not Linux: containerlab is missing anyway
	}
	_, inContainer := os.Stat("/.dockerenv")
	if inContainer == nil && !isMounted(dir, string(mounts)) {
		return dir, `the agent has no labs directory; start it with -v "$PWD":"$PWD" -w "$PWD"`
	}
	return dir, ""
}

// isMounted reports whether dir is inside a mount other than the root.
func isMounted(dir, mountinfo string) bool {
	for line := range strings.Lines(mountinfo) {
		fields := strings.Fields(line)
		if len(fields) < 5 || fields[4] == "/" {
			continue
		}
		// Spaces and the like are octal escapes in this file.
		point, err := strconv.Unquote(`"` + strings.ReplaceAll(fields[4], `"`, `\"`) + `"`)
		if err == nil && (dir == point || strings.HasPrefix(dir, point+"/")) {
			return true
		}
	}
	return false
}

func missingPrivileges() string {
	const netAdmin, sysAdmin = 12, 21
	status, err := os.ReadFile("/proc/self/status")
	if err != nil {
		return ""
	}
	for line := range strings.Lines(string(status)) {
		if value, ok := strings.CutPrefix(line, "CapEff:"); ok {
			caps, err := strconv.ParseUint(strings.TrimSpace(value), 16, 64)
			if err == nil && caps>>netAdmin&1 == 1 && caps>>sysAdmin&1 == 1 {
				return ""
			}
		}
	}
	return "the agent was started without --privileged, which containerlab needs"
}

func (r *labRunner) topology(unit string) string { return filepath.Join(r.dir, unit, topologyFile) }

// saved reports whether the unit's files are on this machine already.
func (r *labRunner) saved(unit string) bool {
	info, err := os.Stat(r.topology(unit))
	return err == nil && info.Mode().IsRegular()
}

// deploy starts a unit. It uses the files that are there, which may hold the
// learner's work. With fresh it moves them aside and downloads new ones.
func (r *labRunner) deploy(ctx context.Context, unit string, fresh bool, out io.Writer) error {
	target := filepath.Join(r.dir, unit)
	if !r.saved(unit) || fresh {
		fmt.Fprintf(out, "Downloading %s from %s\n", unit, r.site)
		staged, err := r.download(ctx, unit)
		if err != nil {
			return err
		}
		defer os.RemoveAll(staged)
		if _, err := os.Lstat(target); err == nil {
			if !fresh {
				return fmt.Errorf("%s exists but has no %s; move it away and try again", target, topologyFile)
			}
			old := target + ".old-" + time.Now().Format("20060102-150405")
			if err := os.Rename(target, old); err != nil {
				return err
			}
			fmt.Fprintf(out, "Your earlier files are now in %s\n", old)
		}
		if err := os.Rename(staged, target); err != nil {
			return err
		}
	}
	// --reconfigure also clears what a failed deploy left behind.
	return r.run(ctx, out, "deploy", "--reconfigure", "--topo", r.topology(unit))
}

// destroy leaves all files alone: no --cleanup, because some node kinds keep
// their saved configuration in the lab directory.
func (r *labRunner) destroy(ctx context.Context, topo string, out io.Writer) error {
	return r.run(ctx, out, "destroy", "--topo", topo)
}

func (r *labRunner) run(ctx context.Context, out io.Writer, args ...string) error {
	ctx, cancel := context.WithTimeout(ctx, runLimit)
	defer cancel()
	cmd := exec.CommandContext(ctx, r.clab, args...)
	cmd.Dir = r.dir
	cmd.Env = append(os.Environ(), "NO_COLOR=1", "CLAB_VERSION_CHECK=disable")
	cmd.Stdout, cmd.Stderr = out, out
	cmd.Cancel = func() error { return cmd.Process.Signal(syscall.SIGTERM) }
	cmd.WaitDelay = 5 * time.Second
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			err = ctx.Err()
		}
		return fmt.Errorf("containerlab %s: %w", args[0], err)
	}
	return nil
}

// download unpacks the unit's bundle into a new directory beside the others.
func (r *labRunner) download(ctx context.Context, unit string) (staged string, err error) {
	ctx, cancel := context.WithTimeout(ctx, downloadLimit)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, r.site+"/api/units/"+unit+"/lab", nil)
	if err != nil {
		return "", err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("download the lab: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return "", fmt.Errorf("%s has no lab called %s", r.site, unit)
	}
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("download the lab: %s answered %s", r.site, res.Status)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxBundle+1))
	if err != nil {
		return "", fmt.Errorf("download the lab: %w", err)
	}
	if len(data) > maxBundle {
		return "", errors.New("the lab bundle is too large")
	}
	staged, err = os.MkdirTemp(r.dir, "."+unit+"-")
	if err != nil {
		return "", err
	}
	defer func() {
		if err != nil {
			os.RemoveAll(staged)
		}
	}()
	if err := unpack(data, unit, staged); err != nil {
		return "", fmt.Errorf("unpack the lab: %w", err)
	}
	name, err := topologyName(filepath.Join(staged, topologyFile))
	if err != nil {
		return "", err
	}
	if name != unit { // it could replace a different lab
		return "", fmt.Errorf("the downloaded lab is called %q, not %q", name, unit)
	}
	return staged, giveToOwner(staged, r.dir)
}

// unpack writes the files under <unit>/ in the archive to dir.
func unpack(data []byte, unit, dir string) error {
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return err
	}
	left := int64(maxBundle)
	for _, f := range archive.File {
		if f.FileInfo().IsDir() {
			continue
		}
		name, ok := strings.CutPrefix(f.Name, unit+"/")
		if !ok || !filepath.IsLocal(name) || path.Clean(name) != name || !f.Mode().IsRegular() {
			return fmt.Errorf("unexpected entry %q", f.Name)
		}
		target := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		n, err := writeEntry(f, target, left)
		if err != nil {
			return err
		}
		left -= n
	}
	return nil
}

func writeEntry(f *zip.File, target string, limit int64) (int64, error) {
	in, err := f.Open()
	if err != nil {
		return 0, err
	}
	defer in.Close()
	out, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return 0, err
	}
	n, err := io.Copy(out, io.LimitReader(in, limit+1))
	if err == nil && n > limit {
		err = errors.New("the lab is too large")
	}
	return n, errors.Join(err, out.Close())
}

func topologyName(file string) (string, error) {
	data, err := os.ReadFile(file)
	if err != nil {
		return "", err
	}
	var topo struct {
		Name string `yaml:"name"`
	}
	if err := yaml.Unmarshal(data, &topo); err != nil {
		return "", fmt.Errorf("read %s: %w", topologyFile, err)
	}
	return topo.Name, nil
}

// giveToOwner lets the learner edit the files: the agent runs as root, so they
// get the owner of the labs directory. MkdirTemp also made dir private.
func giveToOwner(dir, like string) error {
	if err := os.Chmod(dir, 0o755); err != nil {
		return err
	}
	info, err := os.Stat(like)
	if err != nil {
		return err
	}
	owner, ok := info.Sys().(*syscall.Stat_t)
	if !ok || os.Geteuid() != 0 {
		return nil
	}
	return filepath.WalkDir(dir, func(p string, _ fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		return os.Lchown(p, int(owner.Uid), int(owner.Gid))
	})
}

// readTasks returns the tasks.yaml beside a topology file, ready for JSON, or
// an empty list of objectives if the lab has none.
func readTasks(topo string) (any, error) {
	none := map[string]any{"objectives": []any{}}
	if topo == "" {
		return none, nil
	}
	f, err := os.Open(filepath.Join(filepath.Dir(topo), tasksFile))
	if errors.Is(err, fs.ErrNotExist) {
		return none, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxTopologyFile))
	if err != nil {
		return nil, err
	}
	var tasks map[string]any
	if err := yaml.Unmarshal(data, &tasks); err != nil {
		return nil, fmt.Errorf("read %s: %w", tasksFile, err)
	}
	if tasks["objectives"] == nil {
		return none, nil
	}
	return tasks, nil
}
