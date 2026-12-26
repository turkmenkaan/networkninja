#!/bin/sh
# dev2 - a monitored device (GUIDED starting state).
#
# Identical to dev1 except for the addresses and the collector it points at.
# This is the device objective 4 polls by name: `snmpget` of sysName.0 against
# 10.0.72.11 has to answer "netplus-dev2".
#
#   eth1  10.0.72.11/24   the collector is 10.0.72.1 on this link
#   eth2  10.0.12.2/24    to dev1. CARRIES NOTHING. Safe to take down.
#
# Bind-mount guard: Docker silently creates a missing bind source as an empty
# DIRECTORY, and snmpd would then start on defaults and time out every poll
# with nothing in the logs.
if [ ! -f /etc/snmp/snmpd.conf ]; then
  echo "FATAL: /etc/snmp/snmpd.conf is not a regular file. The bind mount did"
  echo "not land - on macOS this happens when the lab directory sits outside"
  echo "the paths your Docker VM shares (usually only your home directory)."
  exit 1
fi

# `logger` and `syslogd` are busybox builtins in the base image and are not
# installed by any of these.
# TO-CONFIRM: net-snmp, net-snmp-tools and jq were confirmed to resolve on
# alpine:3.22 for snmp-observe-a-walk; the boot-time CDN dependency remains.
apk add --no-cache iproute2 iputils jq net-snmp net-snmp-tools \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

for i in 1 2; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.72.11/24 dev eth1
ip addr add 10.0.12.2/24 dev eth2

# Containerlab's management default route, deleted AFTER apk add, which needs
# it. The collector is directly connected on eth1.
ip route del default 2>/dev/null || true

# ---------------------------------------------------------------------------
# TODO: forward this device's logs to the collector.
#
#   Add `-R 10.0.72.1:514 -L` to the syslogd line below, so it reads:
#     syslogd -C64 -R 10.0.72.1:514 -L
#
#   Note the address. dev2 reaches the collector at 10.0.72.1, not at the
#   10.0.71.1 dev1 uses: same collector, different link. On a real LAN every
#   device would name one address.
#
#     -R HOST:PORT   forward every message to that collector, UDP
#     -L             also keep logging locally, so the device does not give up
#                    its own copy
#     -C64           without -R, this is all there is: a 64 KiB shared-memory
#                    ring buffer on this box, readable with `logread`
#
# TO-CONFIRM: -R support in this busybox build, the -C size argument, and that
# the facility and severity set with `logger -p` survive the forward.
# ---------------------------------------------------------------------------
syslogd -C64

# PID 1 in the foreground. This invocation is the one proven in
# snmp-observe-a-walk: -f foreground, -Lo log to stdout, -c read the config.
exec snmpd -f -Lo -c /etc/snmp/snmpd.conf
