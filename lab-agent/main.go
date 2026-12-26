// Command lab-agent serves a browser terminal into one running containerlab
// node. Phase 0 prototype; see docs/plans/lab-console.md.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/moby/moby/client"
)

func main() {
	container := flag.String("container", "clab-bgp-ebgp-peering-r1", "containerlab node to attach to")
	port := flag.Int("port", 7690, "port to listen on (always on 127.0.0.1)")
	flag.Parse()
	if err := run(*container, *port); err != nil {
		log.Fatal(err)
	}
}

func run(container string, port int) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	cli, err := client.New(client.FromEnv)
	if err != nil {
		return fmt.Errorf("docker client: %w", err)
	}
	defer cli.Close()
	docker := &dockerBackend{cli: cli, cmd: []string{"vtysh"}}

	// Fail early on a wrong container; every connection checks again.
	if _, err := docker.Resolve(ctx, container); err != nil {
		return fmt.Errorf("refusing to start: %w", err)
	}

	p := strconv.Itoa(port)
	s := &server{
		backend:   docker,
		container: container,
		token:     randomHex(32),
		hosts:     []string{net.JoinHostPort("127.0.0.1", p), net.JoinHostPort("localhost", p)},
		ctx:       ctx,
	}
	// Loopback is deliberately not configurable.
	ln, err := net.Listen("tcp", s.hosts[0])
	if err != nil {
		return err
	}
	srv := &http.Server{Handler: s.handler(), ReadHeaderTimeout: 5 * time.Second}
	go func() {
		<-ctx.Done()
		srv.Shutdown(context.Background())
	}()

	fmt.Printf("Lab Console for %s:\n\n  http://%s/?token=%s\n\n", container, s.hosts[0], s.token)
	if err := srv.Serve(ln); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	// Shutdown ignores WebSockets, so wait until their sessions are cleaned up.
	s.sessions.Wait()
	return nil
}
