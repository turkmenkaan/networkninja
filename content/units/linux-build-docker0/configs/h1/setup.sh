#!/bin/sh
# Starting state for h1 (CHALLENGE LAB: blank slate).
# Only the lab link is addressed. Everything else is yours to build.

# containerlab wires eth1 in after the container starts; wait for it.
while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done
ip addr add 10.0.0.1/24 dev eth1
ip link set eth1 up

# Start from a typical fresh server: IPv4 forwarding off. (Lab containers
# otherwise inherit forwarding=1 from the Docker host.)
sysctl -qw net.ipv4.ip_forward=0

echo "h1: lab ready"
