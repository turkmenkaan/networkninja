#!/bin/sh
# h1 - SITE A host, 192.168.10.11/24 (boots fully configured).
#
# h1 is not the exercise. It boots complete so that the spec has a fixed
# endpoint to be written against: this is the machine in Site A that has to
# reach the collector in Site B, and it is already doing everything it can do
# on its own.
#
# It is also already shipping its logs to the collector at 192.168.20.10,
# which is a useful piece of evidence: until the tunnel exists, those
# messages go nowhere at all, silently, because syslog over UDP never tells
# anybody it failed. When h1's messages start appearing on the collector, the
# tunnel is carrying more than ping.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`), so
# the real tools come from packages. jq is here because a verification check
# runs on this node.
# TO-CONFIRM: package names on alpine:3.22.
apk add --no-cache iproute2 iputils curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.10.11/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, off-segment traffic leaves through
# eth0 instead of through r1, which makes a missing tunnel invisible. Delete
# it, then install the intended default via the site gateway.
ip route del default 2>/dev/null || true
ip route add default via 192.168.10.1

# busybox syslogd, forwarding everything to the collector in Site B. -R takes
# HOST[:PORT]; 514/udp is syslog. This needs no package: syslogd and logger
# are busybox applets. It also DAEMONIZES, so it returns immediately and the
# foreground process below is what PID 1 ends up being.
# TO-CONFIRM: that busybox on alpine:3.22 ships the syslogd applet with -R
# built in, and that /sbin/syslogd exists.
syslogd -R 192.168.20.10:514 \
  || echo "WARN: busybox syslogd would not start; remote logging from h1 is off"

# Nothing else runs here, so PID 1 idles in the foreground.
exec tail -f /dev/null
