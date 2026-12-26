#!/bin/sh
# Reference solution for linux-host-as-router, client part. Run on client:
#   docker exec -i clab-linux-host-as-router-client sh < solution/client/solution.sh
ip route add 10.2.0.0/24 via 10.1.0.1
