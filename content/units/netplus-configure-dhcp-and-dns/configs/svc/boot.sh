#!/bin/sh
# svc - the services host (GUIDED starting state).
#
# What is pre-staged: the tools, forwarding, all three segment interfaces
# addressed and up, the management default route removed, and a dnsmasq that
# starts cleanly.
# What is yours: everything dnsmasq actually HANDS OUT. See
# /etc/dnsmasq.conf (the file is configs/svc/dnsmasq.conf on your host).
#
#   eth1  192.168.51.1/24   h1's segment,  DHCP scope + gateway
#   eth2  192.168.52.1/24   h2's segment,  DHCP scope + gateway + reservation
#   eth3  192.168.53.1/24   srv's segment, no DHCP, srv is static on .20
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
# bind-tools is `dig`; tcpdump is here so you can watch DORA from the server
# side as well as the client side.
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq dnsmasq bind-tools tcpdump \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# This box is the router for all three segments as well as the services host.
# Without this, h1 can get a lease and still never reach srv.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1

# Bring every segment interface up and address it. Addressing is not the
# exercise here; what the server GIVES OUT is.
for i in 1 2 3; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done
ip addr add 192.168.51.1/24 dev eth1
ip addr add 192.168.52.1/24 dev eth2
ip addr add 192.168.53.1/24 dev eth3

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Deleted AFTER apk add, which needs it. Left in
# place it would give this box a path that has nothing to do with the lab.
ip route del default 2>/dev/null || true

# dnsmasq writes its lease database here. If the directory is missing it
# refuses to start, and the node would look like a bind-mount failure.
# TO-CONFIRM: default leasefile path on the packaged version.
mkdir -p /var/lib/misc

# `-k` keeps dnsmasq in the foreground, which is what PID 1 must do or the
# container exits. It also means dnsmasq does NOT re-read this config on its
# own: after you edit configs/svc/dnsmasq.conf, restart the node with
#   docker restart clab-netplus-configure-dhcp-and-dns-svc
# TO-CONFIRM (item 4 in topology.clab.yml): that a containerlab node keeps its
# veths across a docker restart. If not, destroy and deploy instead.
exec dnsmasq -k --conf-file=/etc/dnsmasq.conf
