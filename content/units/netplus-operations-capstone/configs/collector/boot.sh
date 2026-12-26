#!/bin/sh
# collector - SITE B management host, 192.168.20.10/24 (CHALLENGE state).
#
# Addressed, routed, and carrying the packages this lab needs. Nothing is
# configured and nothing is running: /etc/rsyslog.conf is a comment header,
# rsyslogd is not started, sshd is not started. Everything this machine
# should do is the exercise.
#
#   eth1 192.168.20.10/24, default via 192.168.20.1
#
# Unlike the services capstone, this node does NOT start its daemon on an
# empty config to keep a foreground PID 1. rsyslogd's behaviour when handed a
# configuration with no actions in it is unverified (it may refuse to stay
# up), so the shipped node idles instead and starting things is part of
# commissioning it. See item 3 of the TO-CONFIRM block in topology.clab.yml.
#
# Bind-mount guard. Docker silently creates the host side of a bind mount as
# an empty DIRECTORY when it cannot see the source path, and a service then
# starts on defaults with nothing in the logs. Fail loudly instead.
if [ ! -f /etc/rsyslog.conf ]; then
  echo "FATAL: /etc/rsyslog.conf is not a regular file. The bind mount did not"
  echo "land - on macOS this happens when the lab directory sits outside the"
  echo "paths your Docker VM shares (usually only your home directory)."
  exit 1
fi

# net-snmp-tools supplies snmpget and snmpwalk, which is how this node polls
# the two routers. rsyslog is the collector daemon. openssh is the SSH server
# this node has to present to the jump host. jq is here because two
# verification checks run on this node.
# TO-CONFIRM: package names on alpine:3.22. `net-snmp-tools` has precedent
# (content/units/snmp-observe-a-walk); `rsyslog` and `openssh` have none.
apk add --no-cache iproute2 iputils net-snmp-tools rsyslog openssh curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.20.10/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. That management network can reach every other node
# in the lab, which would let this collector be reached for reasons that have
# nothing to do with the network you are building. Delete it, then install
# the intended default via the Site B gateway.
ip route del default 2>/dev/null || true
ip route add default via 192.168.20.1

# PID 1 has to stay in the foreground or the container exits. Nothing else
# runs on this node yet.
exec tail -f /dev/null
