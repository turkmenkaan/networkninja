#!/bin/sh
# net - the untrusted outside (fully configured, nothing to do here).
#
# ============================ READ THIS ============================
# net HAS A ROUTE BACK INTO PRIVATE SPACE, and that is deliberate. It is the
# opposite of what netplus-configure-nat-and-pat does, where `net` is given no
# route toward 192.168.0.0/16 so that reachability can only come from address
# translation.
#
# There is no translation anywhere in this lab. The subject is FILTERING. If
# net could not route back into private space, then "the outside cannot reach
# the trusted LAN" would be true before the learner wrote a single rule, and
# two of this lab's objectives would grade a routing table instead of a
# firewall.
#
# So routing works perfectly in every direction here, from the first boot. The
# only thing standing between any two zones is fw's ruleset. That is what makes
# each probe a test of a rule rather than a test of the topology.
# ===================================================================
#
# net also runs a web server, so "the trusted LAN may reach the outside" has a
# real service to reach rather than just an address to ping.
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
# not. TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq curl busybox-extras \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 203.0.113.10/24 dev eth1

# Containerlab's management default route goes, as everywhere else.
ip route del default 2>/dev/null || true

# The deliberate route back toward both private zones, explained at the top of
# this file. It is written as one /16 rather than a default route so that it
# reads as a decision somebody made rather than as leftover plumbing.
ip route add 192.168.0.0/16 via 203.0.113.1

# One line of content so it is unmistakable in a terminal.
mkdir -p /www
echo 'net: you have reached the outside world at 203.0.113.10' > /www/index.html

# `-f` keeps httpd in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM the applet name: if this fails with "httpd: not
# found", try `exec busybox-extras httpd -f -p 80 -h /www` instead.
exec httpd -f -p 80 -h /www
