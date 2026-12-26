package main

import (
	"encoding/json"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/moby/moby/api/types/container"
)

type schema struct {
	Ref                  string            `json:"$ref"`
	Type                 string            `json:"type"`
	Const                string            `json:"const"`
	Enum                 []string          `json:"enum"`
	OneOf                []schema          `json:"oneOf"`
	Properties           map[string]schema `json:"properties"`
	Required             []string          `json:"required"`
	AdditionalProperties *bool             `json:"additionalProperties"`
	Items                *schema           `json:"items"`
	MinItems, MaxItems   int
	Minimum, Maximum     int
	ContentEncoding      string
	Definitions          map[string]schema `json:"definitions"`
}

// goTypes pairs every object in the schema with its Go struct.
var goTypes = map[string]reflect.Type{
	"TermOpen":      reflect.TypeFor[termOpen](),
	"TermInput":     reflect.TypeFor[termInput](),
	"TermResize":    reflect.TypeFor[termResize](),
	"TermTakeover":  reflect.TypeFor[termTakeover](),
	"TermClose":     reflect.TypeFor[termClose](),
	"TermStatus":    reflect.TypeFor[termStatus](),
	"TermOutput":    reflect.TypeFor[termOutput](),
	"TermClosed":    reflect.TypeFor[termClosed](),
	"LabState":      reflect.TypeFor[labState](),
	"LabOperation":  reflect.TypeFor[labOperation](),
	"DeployRequest": reflect.TypeFor[deployRequest](),
	"Unit":          reflect.TypeFor[unit](),
	"ExecRequest":   reflect.TypeFor[execRequest](),
	"ExecResult":    reflect.TypeFor[execResult](),
	"LabList":       reflect.TypeFor[labList](),
	"Lab":           reflect.TypeFor[lab](),
	"Node":          reflect.TypeFor[node](),
	"Position":      reflect.TypeFor[position](),
	"Link":          reflect.TypeFor[link](),
	"Endpoint":      reflect.TypeFor[endpoint](),
}

func loadSchema(t *testing.T) map[string]schema {
	t.Helper()
	raw, err := os.ReadFile("protocol/protocol.schema.json")
	if err != nil {
		t.Fatal(err)
	}
	var root schema
	if err := json.Unmarshal(raw, &root); err != nil {
		t.Fatal(err)
	}
	return root.Definitions
}

func TestProtocolMatchesSchema(t *testing.T) {
	defs := loadSchema(t)
	for name, def := range defs {
		if def.Type != "object" {
			continue
		}
		goType, ok := goTypes[name]
		if !ok {
			t.Errorf("schema object %s has no Go type", name)
			continue
		}
		if def.AdditionalProperties == nil || *def.AdditionalProperties {
			t.Errorf("%s: additionalProperties must be false", name)
		}
		seen := map[string]bool{}
		for i := range goType.NumField() {
			f := goType.Field(i)
			key, opts, _ := strings.Cut(f.Tag.Get("json"), ",")
			seen[key] = true
			prop, ok := def.Properties[key]
			if !ok {
				t.Errorf("%s.%s is not in the schema", name, key)
				continue
			}
			if required := slices.Contains(def.Required, key); required == (opts == "omitempty") {
				t.Errorf("%s.%s: required=%v in the schema, but Go options are %q", name, key, required, opts)
			}
			checkType(t, name+"."+key, defs, prop, f.Type)
		}
		for key := range def.Properties {
			if !seen[key] {
				t.Errorf("%s.%s is missing in Go", name, key)
			}
		}
	}
	for name := range goTypes {
		if _, ok := defs[name]; !ok {
			t.Errorf("Go type %s is not in the schema", name)
		}
	}
}

func checkType(t *testing.T, path string, defs map[string]schema, s schema, g reflect.Type) {
	t.Helper()
	if g.Kind() == reflect.Pointer {
		g = g.Elem()
	}
	if s.Ref != "" {
		name := strings.TrimPrefix(s.Ref, "#/definitions/")
		if want, ok := goTypes[name]; ok {
			if g != want {
				t.Errorf("%s: Go type is %v, want %v", path, g, want)
			}
			return
		}
		s = defs[name]
	}
	kind := s.Type
	if s.Const != "" || s.Enum != nil {
		kind = "string"
	}
	ok := false
	switch kind {
	case "string":
		if s.ContentEncoding == "base64" {
			ok = g == reflect.TypeFor[[]byte]()
		} else {
			ok = g.Kind() == reflect.String
		}
	case "integer":
		ok = g.Kind() == reflect.Int || g.Kind() == reflect.Uint && s.Minimum >= 0
	case "number":
		ok = g.Kind() == reflect.Float64
	case "boolean":
		ok = g.Kind() == reflect.Bool
	case "array":
		if g.Kind() == reflect.Array {
			ok = s.MinItems == g.Len() && s.MaxItems == g.Len()
		} else {
			ok = g.Kind() == reflect.Slice
		}
		if ok {
			checkType(t, path+"[]", defs, *s.Items, g.Elem())
		}
	}
	if !ok {
		t.Errorf("%s: schema type %q does not fit Go type %v", path, kind, g)
	}
}

func TestSchemaValues(t *testing.T) {
	defs := loadSchema(t)
	if d := defs["Dimension"]; d.Minimum != 1 || d.Maximum != maxDimension {
		t.Errorf("Dimension is %d..%d, Go allows 1..%d", d.Minimum, d.Maximum, maxDimension)
	}
	reasons := []string{string(reasonExited), string(reasonNodeStopped), string(reasonRefused), string(reasonError)}
	if got := defs["CloseReason"].Enum; !slices.Equal(got, reasons) {
		t.Errorf("CloseReason = %v, Go has %v", got, reasons)
	}
	actions := []string{string(actionDeploy), string(actionDestroy)}
	if got := defs["LabAction"].Enum; !slices.Equal(got, actions) {
		t.Errorf("LabAction = %v, Go has %v", got, actions)
	}
	progress := []string{string(operationRunning), string(operationSucceeded), string(operationFailed)}
	if got := defs["OperationState"].Enum; !slices.Equal(got, progress) {
		t.Errorf("OperationState = %v, Go has %v", got, progress)
	}
	states := []string{
		string(container.StateCreated), string(container.StateRunning), string(container.StatePaused),
		string(container.StateRestarting), string(container.StateRemoving), string(container.StateExited),
		string(container.StateDead),
	}
	if got := defs["NodeState"].Enum; !slices.Equal(got, states) {
		t.Errorf("NodeState = %v, Docker has %v", got, states)
	}
	// decodeClient must know exactly the client messages of the schema.
	for _, m := range defs["ClientMessage"].OneOf {
		name := strings.TrimPrefix(m.Ref, "#/definitions/")
		kind := defs[name].Properties["type"].Const
		msg, err := newClientMessage(kind)
		if err != nil || reflect.TypeOf(msg).Elem() != goTypes[name] {
			t.Errorf("newClientMessage(%q) = %T, %v", kind, msg, err)
		}
	}
	// The constructors in Go set the type strings the schema names.
	for name, msg := range map[string]any{
		"TermStatus":   newTermStatus(1, true, size{1, 1}),
		"TermOutput":   newTermOutput(1, nil, false),
		"TermClosed":   newTermClosed(1, ending{}),
		"LabState":     newLabState(nil),
		"LabOperation": newLabOperation("", actionDeploy),
	} {
		if got := reflect.ValueOf(msg).FieldByName("Type").String(); got != defs[name].Properties["type"].Const {
			t.Errorf("%s has type %q", name, got)
		}
	}
}
