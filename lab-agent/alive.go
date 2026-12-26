package main

import (
	"errors"
	"net"
	"syscall"
	"time"
)

// An agent proves it is running by holding an abstract Unix socket named after
// its ID. The kernel drops the socket when the process dies, SIGKILL included,
// and it is visible to every process in the same network namespace, which all
// agents share because they run with host networking. (Linux only: elsewhere
// the leading @ is not special.)
func livenessSocket(agentID string) string { return "@lab-agent-" + agentID }

func announceAlive(agentID string) (net.Listener, error) {
	ln, err := net.Listen("unix", livenessSocket(agentID))
	if err != nil {
		return nil, err
	}
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			conn.Close()
		}
	}()
	return ln, nil
}

// agentAlive reports false only when the kernel says nobody holds the socket.
func agentAlive(agentID string) bool {
	conn, err := net.DialTimeout("unix", livenessSocket(agentID), time.Second)
	if err == nil {
		conn.Close()
		return true
	}
	return !errors.Is(err, syscall.ECONNREFUSED)
}
