#!/bin/sh
# svc - the services host, and also the router for this lab.
#
# Interfaces:
#   eth1  192.168.51.1/24   design floor      (DHCP clients)
#   eth2  192.168.52.1/24   warehouse office  (DHCP clients)
#   eth3  192.168.53.1/24   server segment    (srv is .20, static)
#   eth4  192.168.54.1/24   NOC segment       (mon is .30, static)
#
# Bind-mount guard. Docker silently creates the host side of a bind mount as an
# empty DIRECTORY when it cannot see the source path, and the service then
# starts on defaults with nothing in the logs. Fail loudly instead.
if [ ! -f /etc/dnsmasq.conf ]; then
  echo "FATAL: /etc/dnsmasq.conf is not a regular file. The bind mount did not"
  echo "land - on macOS this happens when the lab directory sits outside the"
  echo "paths your Docker VM shares (usually only your home directory)."
  exit 1
fi

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# `dig` lives in bind-tools on Alpine, not in a package called dig.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq bind-tools dnsmasq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only forwards between interfaces when told to. Without this, svc
# is four separate hosts wearing a trenchcoat, and h1 could not ping the server
# segment at all. That would quietly turn ticket 1 into a connectivity fault,
# which is exactly the confusion this lab exists to teach you to avoid.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# One gateway address per segment.
i=1
for a in 192.168.51.1 192.168.52.1 192.168.53.1 192.168.54.1; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip addr add $a/24 dev eth$i
  ip link set eth$i up
  i=$((i + 1))
done

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, traffic that should be following this
# lab's routing quietly leaves through eth0 instead. svc needs no default route:
# every segment in this lab is directly connected to it.
ip route del default 2>/dev/null || true

# The lease file's directory is not guaranteed to exist in a minimal image.
mkdir -p /var/lib/misc

# `-k` keeps dnsmasq in the foreground, which is what PID 1 must do or the
# container exits. Its log goes to stderr, so `docker logs` on this node is a
# live view of every DHCP exchange and every DNS query in the lab.
exec dnsmasq -k --conf-file=/etc/dnsmasq.conf
