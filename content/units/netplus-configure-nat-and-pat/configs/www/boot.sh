#!/bin/sh
# www - the inside web server (fully configured, nothing to do here).
#
# A private host that the outside world is supposed to reach on exactly one
# port, once you have built the port forward. Until then it is as unreachable
# from outside as h1 is, because 192.168.20.0/24 is not routable out there.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# busybox-extras carries the `httpd` applet on Alpine; the base busybox does
# not. TO-CONFIRM the package and applet names, and see the note at the exec
# line below for the fallback.
apk add --no-cache iproute2 iputils jq busybox-extras \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 192.168.20.20/24 dev eth1

# Containerlab's management default route has to go, for the same reason it
# goes everywhere else in this path: with it in place the return traffic for a
# forwarded connection could leave through eth0 instead of the gateway, and the
# port forward would look broken for a reason that has nothing to do with NAT.
# This runs after apk, which needs that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# Replies to a forwarded connection go back the way they came, through gw,
# which un-translates them on the way out.
ip route add default via 192.168.20.1

# One line of content, so the page is easy to recognise on the far side of two
# translations. Keep it on ONE line: tasks.yaml compares the body as a string.
mkdir -p /www
echo 'www: the inside web server on 192.168.20.20' > /www/index.html

# `-f` keeps httpd in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM the applet name: if this fails with "httpd: not
# found", try `exec busybox-extras httpd -f -p 80 -h /www` instead.
exec httpd -f -p 80 -h /www
