package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"math"
	"os"
	"slices"
	"strconv"
	"strings"

	"go.yaml.in/yaml/v3"
)

// Labels containerlab puts on every node it creates.
const (
	labLabel  = "containerlab"
	nodeLabel = "clab-node-name"
	kindLabel = "clab-node-kind"
	topoLabel = "clab-topo-file"
)

const maxTopologyFile = 1 << 20

// nodeContainer is a container that carries containerlab's labels.
type nodeContainer struct {
	ID     string
	Image  string
	State  nodeState
	Labels map[string]string
}

func (c nodeContainer) lab() string  { return c.Labels[labLabel] }
func (c nodeContainer) name() string { return c.Labels[nodeLabel] }

func isLabNode(labels map[string]string) bool {
	return labels[labLabel] != "" && labels[nodeLabel] != ""
}

// listLabs describes every lab Docker knows about right now.
func listLabs(ctx context.Context, b backend) ([]lab, error) {
	containers, err := b.Nodes(ctx)
	if err != nil {
		return nil, err
	}
	byLab := map[string][]nodeContainer{}
	for _, c := range containers {
		byLab[c.lab()] = append(byLab[c.lab()], c)
	}
	labs := []lab{}
	for _, name := range slices.Sorted(maps.Keys(byLab)) {
		labs = append(labs, describeLab(name, byLab[name]))
	}
	return labs, nil
}

func describeLab(name string, containers []nodeContainer) lab {
	l := lab{Name: name, Nodes: []node{}, Links: []link{}}
	for _, c := range containers {
		l.Nodes = append(l.Nodes, node{
			Name:     c.name(),
			Kind:     c.Labels[kindLabel],
			Image:    c.Image,
			State:    c.State,
			Icon:     c.Labels["graph-icon"],
			Position: parsePosition(c.Labels["graph-posX"], c.Labels["graph-posY"]),
		})
	}
	slices.SortFunc(l.Nodes, func(a, b node) int { return cmp.Compare(a.Name, b.Name) })
	links, err := readLinks(containers[0].Labels[topoLabel])
	if err != nil {
		l.LinksError = err.Error()
	}
	l.Links = append(l.Links, links...)
	return l
}

func parsePosition(x, y string) *position {
	px, errX := strconv.ParseFloat(x, 64)
	py, errY := strconv.ParseFloat(y, 64)
	// JSON has no NaN or infinity.
	if errX != nil || errY != nil || math.IsNaN(px+py) || math.IsInf(px, 0) || math.IsInf(py, 0) {
		return nil
	}
	return &position{X: px, Y: py}
}

// readLinks reads the links from a topology file. Container labels do not
// carry them. It may return some links together with an error.
func readLinks(path string) ([]link, error) {
	if path == "" {
		return nil, fmt.Errorf("the containers have no %s label", topoLabel)
	}
	// Check first: opening a FIFO or device would block or never end.
	info, err := os.Stat(path)
	if err != nil {
		return nil, fmt.Errorf("the agent cannot read the topology file; mount its directory at the same path: %w", err)
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("topology file %s is not a regular file", path)
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("the agent cannot read the topology file: %w", err)
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, maxTopologyFile+1))
	if err != nil {
		return nil, fmt.Errorf("read topology file: %w", err)
	}
	if len(raw) > maxTopologyFile {
		return nil, fmt.Errorf("topology file %s is larger than %d bytes", path, maxTopologyFile)
	}
	return parseLinks(raw)
}

func parseLinks(raw []byte) ([]link, error) {
	var file struct {
		Topology struct {
			Links []struct {
				Endpoints []yaml.Node `yaml:"endpoints"`
			} `yaml:"links"`
		} `yaml:"topology"`
	}
	if err := yaml.Unmarshal(raw, &file); err != nil {
		return nil, fmt.Errorf("parse topology file: %w", err)
	}
	var links []link
	skipped := 0
	for _, l := range file.Topology.Links {
		if len(l.Endpoints) != 2 {
			skipped++
			continue
		}
		a, errA := parseEndpoint(l.Endpoints[0])
		b, errB := parseEndpoint(l.Endpoints[1])
		if errA != nil || errB != nil {
			skipped++
			continue
		}
		links = append(links, link{Endpoints: [2]endpoint{a, b}})
	}
	if skipped > 0 {
		return links, fmt.Errorf("%d links do not join two endpoints and are left out", skipped)
	}
	return links, nil
}

// parseEndpoint accepts both containerlab forms: "r1:eth1" and
// {node: r1, interface: eth1}.
func parseEndpoint(n yaml.Node) (endpoint, error) {
	var e endpoint
	if n.Kind == yaml.ScalarNode {
		var ok bool
		e.Node, e.Interface, ok = strings.Cut(n.Value, ":")
		if !ok {
			return e, errors.New("no interface")
		}
	} else if err := n.Decode(&e); err != nil {
		return e, err
	}
	if e.Node == "" || e.Interface == "" {
		return e, errors.New("incomplete endpoint")
	}
	return e, nil
}

// shellFor picks the command a terminal opens, by image name.
func shellFor(image string) []string {
	base := image[strings.LastIndex(image, "/")+1:]
	base, _, _ = strings.Cut(base, "@")
	base, _, _ = strings.Cut(base, ":")
	if strings.Contains(base, "frr") {
		return []string{"vtysh"}
	}
	return []string{"sh"}
}
