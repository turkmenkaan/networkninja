#!/bin/sh
# Starting state for h2 (CHALLENGE LAB: blank slate).
# Only the lab link is addressed.

while ! ip link show eth1 >/dev/null 2>&1; do sleep 0.2; done
ip addr add 10.0.0.2/24 dev eth1
ip link set eth1 up

echo "h2: lab ready"
