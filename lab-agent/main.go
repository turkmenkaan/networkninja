// Command lab-agent starts and lists containerlab labs on this machine and
// serves browser terminals into their nodes. See docs/plans/lab-console.md.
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
	port := flag.Int("port", 7690, "port to listen on (always on 127.0.0.1)")
	timeout := flag.Duration("session-timeout", 10*time.Minute, "how long a terminal session lives with no browser attached")
	site := flag.String("site", "https://networkninjas.app", "website that labs are downloaded from")
	flag.Parse()
	if err := run(strconv.Itoa(*port), *timeout, *site); err != nil {
		log.Fatal(err)
	}
}

func run(port string, timeout time.Duration, site string) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// Loopback is deliberately not configurable.
	ln, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", port))
	if err != nil {
		return err
	}
	defer ln.Close()
	cli, err := client.New(client.FromEnv)
	if err != nil {
		return fmt.Errorf("docker client: %w", err)
	}
	defer cli.Close()

	docker := &dockerBackend{cli: cli, agentID: randomHex(8)}
	alive, err := announceAlive(docker.agentID)
	if err != nil {
		return fmt.Errorf("liveness socket: %w", err)
	}
	defer alive.Close()
	sweepCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	err = docker.RemoveStale(sweepCtx, agentAlive)
	cancel()
	if err != nil {
		return fmt.Errorf("look for old sessions: %w", err)
	}

	runner := newLabRunner(site)
	if runner.unavailable != "" {
		log.Printf("cannot start or stop labs: %s", runner.unavailable)
	}
	s := newServer(ctx, docker, runner, timeout, port)
	changed := make(chan struct{}, 1)
	go docker.Watch(ctx, func() {
		select {
		case changed <- struct{}{}:
		default: // a refresh is due already
		}
	})
	go s.watchLabs(changed)

	srv := &http.Server{Handler: s.handler(), ReadHeaderTimeout: 5 * time.Second}
	go func() {
		<-ctx.Done()
		srv.Shutdown(context.Background())
	}()
	fmt.Printf("Lab Console:\n\n  http://%s/?token=%s\n\n", s.hosts[0], s.token)
	if err := srv.Serve(ln); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	s.background.Wait()
	s.sessions.closeAll()
	return nil
}
