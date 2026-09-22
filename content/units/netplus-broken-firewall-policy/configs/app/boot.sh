#!/bin/sh
# app - the application server (fully configured, nothing to do here).
#
# Listens on 8080 for the web tier, and when the policy lets it, reaches the
# database on 192.168.30.11:5432 and the document store on 192.168.40.11:80.
#
# THE LISTENER IS busybox httpd, NOT a real application server. This lab grades
# whether a TCP connection is permitted to reach a port, and nothing it teaches
# depends on what answers once it gets there. Using httpd everywhere keeps all
# five service nodes identical apart from a port number, which means a failed
# probe is always a policy result and never an application result.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# busybox-extras carries the `httpd` applet on Alpine; the base busybox does
# not. `nc` is a busybox builtin and needs no package.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq curl busybox-extras \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 192.168.20.11/24 dev eth1

# Containerlab's management default route has to go, or this host could reach
# the data tier without passing through fw and the policy would be decorative.
# This runs after apk, which needs that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# Everything off this segment goes through the firewall.
ip route add default via 192.168.20.1

# One line of content. Keep it on ONE line: checks compare the body as a string.
mkdir -p /www
echo 'app: the application server on 192.168.20.11' > /www/index.html

# `-f` keeps httpd in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM the applet name: if this fails with "httpd: not
# found", try `exec busybox-extras httpd -f -p 8080 -h /www` instead.
exec httpd -f -p 8080 -h /www
