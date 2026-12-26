#!/bin/sh
# files - the internal file server, in the data tier (fully configured).
#
# Serves on port 80. The application server is supposed to be able to fetch
# documents from it. The guest network is supposed to have never heard of it.
#
# The listener is busybox httpd for the same reason as everywhere else in this
# lab: what is being graded is whether a connection is permitted to arrive, not
# what protocol answers. See the comment in configs/db/boot.sh.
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
ip addr add 192.168.40.11/24 dev eth1

# Containerlab's management default route has to go, or a reply could leave
# through eth0 instead of back through fw. This runs after apk, which needs
# that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# Everything off this segment goes through the firewall.
ip route add default via 192.168.40.1

# One line of content, distinctive enough to prove a whole request and a whole
# response made it. Keep it on ONE line: checks compare the body as a string.
mkdir -p /www
echo 'files: the document store on 192.168.40.11' > /www/index.html

# `-f` keeps httpd in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM the applet name: if this fails with "httpd: not
# found", try `exec busybox-extras httpd -f -p 80 -h /www` instead.
exec httpd -f -p 80 -h /www
