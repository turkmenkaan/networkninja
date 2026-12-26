#!/bin/sh
# Reference solution for linux-build-docker0, part 2 of 2. Run on h2:
#   docker exec -i clab-linux-build-docker0-h2 sh < solution/h2/solution.sh

# Without NAT, h2 sees the containers' real 172.17.x.x source addresses,
# so it needs a route back to them via h1.
ip route add 172.17.0.0/16 via 10.0.0.1
