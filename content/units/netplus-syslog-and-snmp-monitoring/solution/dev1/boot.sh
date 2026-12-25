#!/bin/sh
# dev1 - a monitored device (SOLUTION).
#
# The completed device log configuration. ONE FLAG IS THE WHOLE ANSWER, and it
# is on the syslogd line near the bottom: `-R 10.0.71.1:514 -L`.
#
# dev2 AND dev3 ARE THE SAME FILE WITH ONE ADDRESS CHANGED, so they are not
# duplicated here:
#   dev1   syslogd -C64 -R 10.0.71.1:514 -L
#   dev2   syslogd -C64 -R 10.0.72.1:514 -L
#   dev3   syslogd -C64 -R 10.0.73.1:514 -L
# Three different destination addresses for one collector is an artifact of
# this lab's point-to-point shape, where each device meets the collector on its
# own /24. On a real LAN all three would name the same address.
#
# See solution/solution.mdx for why this is a flag on a daemon rather than a
# config file, and for the `nc` fallback if this busybox build has no -R.

if [ ! -f /etc/snmp/snmpd.conf ]; then
  echo "FATAL: /etc/snmp/snmpd.conf is not a regular file. The bind mount did"
  echo "not land - on macOS this happens when the lab directory sits outside"
  echo "the paths your Docker VM shares (usually only your home directory)."
  exit 1
fi

apk add --no-cache iproute2 iputils jq net-snmp net-snmp-tools \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 10.0.71.11/24 dev eth1
ip addr add 10.0.12.1/24 dev eth2
ip addr add 10.0.13.1/24 dev eth3

ip route del default 2>/dev/null || true

# THE ANSWER.
#   -C64                  keep a 64 KiB local ring buffer, readable with `logread`
#   -R 10.0.71.1:514      forward every message to the collector over UDP 514
#   -L                    keep logging locally AS WELL as remotely
#
# -L matters more than it looks. Without it, busybox syslogd forwards INSTEAD
# of keeping a local copy, and a device that keeps nothing is one collector
# outage away from having no logs at all. Local plus remote is the normal
# posture on real gear: the device keeps a short buffer, the collector keeps
# the history.
syslogd -C64 -R 10.0.71.1:514 -L

# PID 1 in the foreground, the invocation proven in snmp-observe-a-walk.
exec snmpd -f -Lo -c /etc/snmp/snmpd.conf
