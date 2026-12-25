#!/bin/sh
# db - the database, in the data tier (fully configured, nothing to do here).
#
# THE LISTENER ON 5432 IS busybox httpd, NOT a database. That is deliberate and
# worth saying plainly: this lab grades whether a TCP connection is permitted
# to reach port 5432, not what speaks on the other side of it. A real database
# would add a service, a data directory and a startup failure mode to a lab
# whose entire subject is the order of six firewall rules. The port number is
# the part that matters, so the port number is the part that is real.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# busybox-extras carries the `httpd` applet on Alpine; the base busybox does
# not. `nc` is a busybox builtin and needs no package.
# TO-CONFIRM: package names, the boot-time CDN dependency, and that busybox
# httpd will bind a non-standard port like 5432 at all.
apk add --no-cache iproute2 iputils jq curl busybox-extras \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 192.168.30.11/24 dev eth1

# Containerlab's management default route has to go, or a reply could leave
# through eth0 instead of back through fw and a filtered flow would look
# permitted. This runs after apk, which needs that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# Everything off this segment goes through the firewall.
ip route add default via 192.168.30.1

# One line of content. Keep it on ONE line: checks compare the body as a string.
mkdir -p /www
echo 'db: the database stand-in on 192.168.30.11' > /www/index.html

# `-f` keeps httpd in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM the applet name: if this fails with "httpd: not
# found", try `exec busybox-extras httpd -f -p 5432 -h /www` instead.
exec httpd -f -p 5432 -h /www
