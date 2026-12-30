#!/bin/sh
# Reference solution for linux-host-as-router, router part. Run on router:
#   docker exec -i clab-linux-host-as-router-router sh < solution/router/solution.sh
sysctl -w net.ipv4.ip_forward=1
