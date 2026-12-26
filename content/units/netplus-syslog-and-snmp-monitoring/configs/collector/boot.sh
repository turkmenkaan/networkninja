#!/bin/sh
# collector - the monitoring station (GUIDED starting state).
#
# This one box plays three roles that are three separate boxes in a real
# network, and it is worth keeping them apart in your head:
#
#   1. SYSLOG COLLECTOR   rsyslogd, receiving on UDP 514   <- YOUR JOB
#   2. TRAP RECEIVER      snmptrapd, receiving on UDP 162  <- boots ready
#   3. SNMP MANAGER       the net-snmp client tools, polling UDP 161
#
# What is pre-staged: the tools, all three interfaces addressed and up, the
# management default route removed, snmptrapd running, and an rsyslogd that
# starts cleanly and listens for nothing at all.
# What is yours: /etc/rsyslog.conf (the file is configs/collector/rsyslog.conf
# on your host). Until you edit it, this collector is deaf.
#
#   eth1  10.0.71.1/24   dev1's link
#   eth2  10.0.72.1/24   dev2's link
#   eth3  10.0.73.1/24   dev3's link
#
# Every device is directly connected, so this node needs no routing at all.
#
# Bind-mount guards. Docker silently creates the host side of a bind mount as
# an empty DIRECTORY when it cannot see the source path, and the service then
# starts on defaults with nothing in the logs. Fail loudly instead. There are
# two files to guard here, and a missing one breaks a different half of the
# lab, so they are checked separately.
if [ ! -f /etc/rsyslog.conf ]; then
  echo "FATAL: /etc/rsyslog.conf is not a regular file. The bind mount did not"
  echo "land - on macOS this happens when the lab directory sits outside the"
  echo "paths your Docker VM shares (usually only your home directory)."
  echo "Move the lab under your home directory and redeploy."
  exit 1
fi
if [ ! -f /etc/snmp/snmptrapd.conf ]; then
  echo "FATAL: /etc/snmp/snmptrapd.conf is not a regular file. The bind mount"
  echo "did not land - see the note above. Without it snmptrapd would start on"
  echo "defaults, refuse every trap for lack of an authCommunity line, and say"
  echo "nothing about it, which looks exactly like a trap that never arrived."
  exit 1
fi

# alpine:3.22 ships busybox only.
#   iproute2        busybox `ip` has no JSON output (`ip -j`)
#   iputils         a `ping` that behaves the way the labs expect
#   jq              tasks.yaml wraps plain-text output as JSON with it
#   net-snmp        snmptrapd (the trap receiver)
#   net-snmp-tools  snmpget / snmpwalk / snmptrap (the manager side)
#   rsyslog         the syslog collector
#
# TO-CONFIRM: net-snmp, net-snmp-tools and jq were confirmed to resolve on
# alpine:3.22 for snmp-observe-a-walk. `rsyslog` WAS NOT. It is the least
# certain package in this lab; see the TO-CONFIRM block in topology.clab.yml
# for the zero-package fallback if this line fails.
apk add --no-cache iproute2 iputils jq net-snmp net-snmp-tools rsyslog \
  || { echo "FATAL: package install failed (no route to the Alpine CDN, or"; \
       echo "the rsyslog package does not resolve on this Alpine version)."; exit 1; }

# One interface per device, each its own /24. Nothing is routed between them:
# this box is an endpoint on three separate links, not a router.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.71.1/24 dev eth1
ip addr add 10.0.72.1/24 dev eth2
ip addr add 10.0.73.1/24 dev eth3

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Deleted AFTER apk add, which needs it. Nothing in
# this lab has any business leaving a directly connected subnet, so the only
# path a syslog message or an SNMP response can take is the one you configured.
ip route del default 2>/dev/null || true

# Where received logs land. rsyslog usually creates a missing directory for a
# file action, but a collector whose log directory does not exist fails in a
# way that reads as "the devices are not sending", so create it up front.
mkdir -p /var/log/remote /var/spool/rsyslog

# ---------------------------------------------------------------------------
# TWO DAEMONS, ONE PID 1.
#
# A container has exactly one PID 1, and when PID 1 exits the container stops.
# This node needs both a syslog collector and a trap receiver, so one of them
# runs in the background and the other is exec'd into PID 1.
#
# snmptrapd goes to the BACKGROUND because it boots ready and is never edited:
# its config is not the learner's, and objective 6 reads a file it writes
# rather than anything it prints.
#
# rsyslogd is EXEC'D INTO THE FOREGROUND because it is the service the whole
# first half of the lab is about. It is the one the learner edits and restarts,
# and being PID 1 means a config error takes the node down loudly instead of
# leaving a half-working collector that quietly files nothing.
#
# Consequence, and it is a real one: nothing supervises snmptrapd. If it dies,
# this node stays up and objective 6 simply never passes. Check it with
#   docker exec -it clab-netplus-syslog-and-snmp-monitoring-collector ps | grep snmptrapd
#
# snmptrapd flags, shaped after the proven `snmpd -f -Lo -c <file>`:
#   -f   foreground (it is backgrounded by the shell, not by itself)
#   -Lf  log to this file. TO-CONFIRM. The proven shape is -Lo (stdout), but
#        stdout here is the container log, which objective 6 cannot grep.
#   -c   read this config
# ---------------------------------------------------------------------------
snmptrapd -f -Lf /var/log/snmptrapd.log -c /etc/snmp/snmptrapd.conf &

# `-n` keeps rsyslogd in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM: the flag, the package, and that /etc/rsyslog.conf
# is the file it reads. It also means rsyslogd does NOT re-read its config on
# its own: after you edit configs/collector/rsyslog.conf, restart the node with
#   docker restart clab-netplus-syslog-and-snmp-monitoring-collector
exec rsyslogd -n
