#!/bin/sh
# web - the screened subnet's web server (fully configured, nothing to do here).
#
# This is the host the whole zone model is built around. It is published: the
# outside world is supposed to reach it on TCP 80, which is exactly why it does
# NOT live in the trusted LAN. A published host is a host that will eventually
# be compromised, and the entire value of a screened subnet is that when this
# one falls over, whoever owns it still cannot open a connection to anything on
# the trusted side.
#
# It listens on TWO ports on purpose:
#   80    the service it exists to provide.
#   8080  a leftover admin page from the previous build that nobody needs.
#         The hardening step at the end of the lab closes it, and objective 7
#         grades that it is gone. It is also what objective 6 probes from the
#         outside to prove the firewall's permit is port-specific rather than
#         host-wide, so the firewall work happens BEFORE the hardening.
#
# `nc` needs no package: it is a busybox applet and is present in the base
# image. `ss` comes from iproute2, installed below, and is what the hardening
# step is verified with.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# busybox-extras carries the `httpd` applet on Alpine; the base busybox does
# not. iproute2 brings `ss`, which objective 7 depends on.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq curl busybox-extras \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 192.168.20.20/24 dev eth1

# Containerlab's management default route has to go, for the same reason it
# goes everywhere else in this path: with it in place, replies could leave
# through eth0 instead of the firewall and the filtering would look broken for
# a reason that has nothing to do with the rules. This runs after apk, which
# needs that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# Everything leaving the screened subnet goes through the firewall, including
# the replies to connections the firewall permitted inbound.
ip route add default via 192.168.20.1

# One line of content each, so a page is easy to recognise on the far side of a
# firewall. Keep them on ONE line: tasks.yaml compares the body as a string.
mkdir -p /www /www-legacy
echo 'web: the screened subnet web server on 192.168.20.20' > /www/index.html
echo 'web: LEGACY ADMIN PAGE on port 8080, nobody needs this' > /www-legacy/index.html

# The port this host does not need. Started WITHOUT `-f`, so busybox httpd
# daemonizes and the script carries on to the real listener below.
# TO-CONFIRM that it daemonizes and returns here; if the script never reaches
# its final `exec`, background this line explicitly with a trailing `&`.
httpd -p 8080 -h /www-legacy

# `-f` keeps httpd in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM the applet name: if this fails with "httpd: not
# found", try `exec busybox-extras httpd -f -p 80 -h /www` instead.
exec httpd -f -p 80 -h /www
