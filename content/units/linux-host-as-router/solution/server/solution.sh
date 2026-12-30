#!/bin/sh
# Reference solution for linux-host-as-router, server part (final state).
# Run on server:
#   docker exec -i clab-linux-host-as-router-server sh < solution/server/solution.sh

# Part 2's asymmetric return path: replies to LAN A leave over the backup link.
ip route replace 10.1.0.0/24 via 10.9.0.1

# Loose reverse-path filtering on eth1 only, so requests that arrive there are
# accepted even though replies leave by eth2. Strict mode stays on elsewhere.
sysctl -w net.ipv4.conf.eth1.rp_filter=2
