#!/bin/sh
# h1 - the trusted LAN client (fully configured, nothing to do here).
#
# An ordinary corporate workstation on 192.168.10.0/24, with its default route
# at the firewall. Everything it sends to any other zone passes through fw's
# forward chain, which is what makes it a useful place to probe from.
#
# h1 ALSO RUNS A WEB SERVER, and that is not decoration. Two of this lab's
# negative objectives probe TCP 80 on this host from the screened subnet and
# from the outside. If nothing were listening here, those probes would fail
# with "connection refused" even with an empty firewall, and both objectives
# would pass while proving absolutely nothing. Call it the internal file
# server: the thing in the trusted zone that the other zones must never be
# able to open a connection to.
#
# The probes in this lab use `curl`, installed below. `nc` is avoided because
# busybox offers its `-z` scan flag only on some builds (see item 4 of the
# TO-CONFIRM block in topology.clab.yml).
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# busybox-extras carries the `httpd` applet on Alpine; the base busybox does
# not. busybox `ip` has no JSON output (`ip -j`), hence iproute2.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq curl busybox-extras \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 192.168.10.11/24 dev eth1

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, h1 can reach other zones WITHOUT
# crossing fw at all, and every filtering objective in this lab becomes a lie.
# This runs after apk, which needs that path to reach the Alpine CDN.
ip route del default 2>/dev/null || true

# The only way out of the trusted LAN is the firewall. That is the definition
# of a zone boundary: there is exactly one door, and it is the one being
# filtered.
ip route add default via 192.168.10.1

# One line of content so it is unmistakable in a terminal.
mkdir -p /www
echo 'h1: the internal file server on 192.168.10.11 (trusted LAN)' > /www/index.html

# `-f` keeps httpd in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM the applet name: if this fails with "httpd: not
# found", try `exec busybox-extras httpd -f -p 80 -h /www` instead.
exec httpd -f -p 80 -h /www
