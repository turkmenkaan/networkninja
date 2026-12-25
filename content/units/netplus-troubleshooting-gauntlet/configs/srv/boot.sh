#!/bin/sh
# srv - the reports server. Two jobs on one box, which is normal for a site
# this size:
#   - dnsmasq, authoritative for the lab.example zone, on eth1 only
#   - busybox httpd on port 80, serving /www
#
#   eth1  10.0.20.20/24, gateway 10.0.20.1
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
if [ ! -f /www/index.html ]; then
  echo "FATAL: /www/index.html is not a regular file. The bind mount did not land."
  exit 1
fi

# alpine:3.22 ships busybox only. `dig` lives in bind-tools on Alpine.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils bind-tools curl jq dnsmasq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip addr add 10.0.20.20/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, replies to the site would leave
# through eth0 instead of the server segment's gateway, which would make this
# server look reachable from places it is not. Delete it, then install the
# intended default.
ip route del default 2>/dev/null || true
ip route add default via 10.0.20.1

# The monthly report people actually download. Half a megabyte is enough to be
# a real transfer rather than a single packet.
dd if=/dev/zero of=/www/report.bin bs=1024 count=512 2>/dev/null \
  || echo "WARN: could not create /www/report.bin"

# busybox httpd serves /www on TCP 80 and daemonizes, because dnsmasq is what
# holds the foreground on this node. TO-CONFIRM: busybox httpd flags on
# alpine:3.22.
httpd -p 80 -h /www \
  || { echo "FATAL: httpd failed to start"; exit 1; }

# `-k` keeps dnsmasq in the foreground, which is what PID 1 must do or the
# container exits. Its log goes to stderr, so `docker logs` on this node is a
# live view of every DNS query the server is actually asked.
exec dnsmasq -k --conf-file=/etc/dnsmasq.conf
