#!/bin/sh
# dev1 - a monitored device (GUIDED starting state).
#
# Every device in this lab plays the same two parts:
#   AGENT    snmpd answers polls on UDP 161 (boots ready, nothing yours)
#   SENDER   a syslog daemon that forwards to the collector    <- YOUR JOB
#
#   eth1  10.0.71.11/24   the collector is 10.0.71.1 on this link
#   eth2  10.0.12.1/24    to dev2. CARRIES NOTHING. Safe to take down.
#   eth3  10.0.13.1/24    to dev3. CARRIES NOTHING. Safe to take down.
#
# eth1 is the only path that matters. eth2 and eth3 exist so that
# `ip link set eth2 down` is a real event on a real interface that cannot cut
# this device off from the collector watching it.
#
# Bind-mount guard: Docker silently creates a missing bind source as an empty
# DIRECTORY, and snmpd would then start on defaults, listen on 161, and time
# out every poll with nothing in the logs.
if [ ! -f /etc/snmp/snmpd.conf ]; then
  echo "FATAL: /etc/snmp/snmpd.conf is not a regular file. The bind mount did"
  echo "not land - on macOS this happens when the lab directory sits outside"
  echo "the paths your Docker VM shares (usually only your home directory)."
  exit 1
fi

# alpine:3.22 ships busybox only.
#   iproute2        busybox `ip` has no JSON output (`ip -j`)
#   iputils         a `ping` that behaves the way the labs expect
#   jq              here for symmetry with the other nodes
#   net-snmp        snmpd, the agent
#   net-snmp-tools  snmptrap, used to fire a trap at the collector by hand
# NOTE: `logger` and `syslogd` are busybox builtins and are NOT installed by
# any of these. They are in the base image, which is exactly why this lab
# grades severities with `logger`.
# TO-CONFIRM: net-snmp, net-snmp-tools and jq were confirmed to resolve on
# alpine:3.22 for snmp-observe-a-walk; the boot-time CDN dependency remains.
apk add --no-cache iproute2 iputils jq net-snmp net-snmp-tools \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Address all three interfaces. Addressing is not the exercise here.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.71.11/24 dev eth1
ip addr add 10.0.12.1/24 dev eth2
ip addr add 10.0.13.1/24 dev eth3

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Deleted AFTER apk add, which needs it. The collector
# is directly connected on eth1, so this device needs no default route at all,
# and deleting it means a log that reaches the collector can only have gone
# out of eth1.
ip route del default 2>/dev/null || true

# ---------------------------------------------------------------------------
# LOCAL LOGGING, AND THE ONE THING THIS DEVICE IS MISSING.
#
# busybox `syslogd` is the log daemon; busybox `logger` is how anything on the
# box writes a message into it. Both are in the base image. Started like this,
# with -C, syslogd keeps messages in a SHARED-MEMORY RING BUFFER on this
# device and sends them precisely nowhere. Read that buffer with:
#   logread
#
# That is the state of a device nobody is monitoring: it knows what happened,
# and the knowledge dies with the box. Which is the whole argument for a
# central collector.
#
# TODO: forward this device's logs to the collector.
#
#   Add `-R 10.0.71.1:514 -L` to the syslogd line below.
#
#     -R HOST:PORT   send every message on to that collector, UDP
#     -L             ALSO keep logging locally. Without -L, busybox syslogd
#                    sends remotely INSTEAD of locally, and a device that
#                    stops keeping its own copy has traded one single point
#                    of failure for another.
#
#   so the line becomes:
#     syslogd -C64 -R 10.0.71.1:514 -L
#
#   10.0.71.1 is THIS DEVICE'S collector address. dev2 uses 10.0.72.1 and dev3
#   uses 10.0.73.1, because each device reaches the same collector over its own
#   point-to-point link. On a real LAN all three would name one address.
#
#   Editing this file needs a node restart to take effect:
#     docker restart clab-netplus-syslog-and-snmp-monitoring-dev1
#   content.mdx shows you how to do it live instead, without a restart, which
#   is faster and lets you watch the first message land.
#
# TO-CONFIRM: that this busybox build supports -R (it needs to have been
# compiled with remote-log support), that -C takes an optional size in KiB the
# way this line assumes, and that the forwarded message keeps the facility and
# severity you set with `logger -p`. If -R turns out to be unavailable, the
# fallback is to build the syslog line by hand and send it with `nc`, which
# content.mdx documents and which shows you the priority number on the wire.
# ---------------------------------------------------------------------------
syslogd -C64

# PID 1 has to stay in the foreground or the container exits, and here PID 1 is
# the SNMP agent. This invocation is the one proven in snmp-observe-a-walk:
#   -f   foreground
#   -Lo  log to stdout, so `docker logs` shows what the agent is doing
#   -c   read the bound config
exec snmpd -f -Lo -c /etc/snmp/snmpd.conf
