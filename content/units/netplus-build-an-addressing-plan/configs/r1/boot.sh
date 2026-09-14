#!/bin/sh
# r1 - the router (GUIDED starting state).
#
# What is pre-staged: the tools, forwarding, the interfaces up, the management
# default route removed, and the IPv6 scenery on the Sales segment.
# What is yours: the four IPv4 gateway addresses, one per segment, derived from
# your VLSM plan.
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
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq dnsmasq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# A Linux box only forwards between interfaces when told to. Without these, r1
# is four separate hosts wearing a trenchcoat.
# TO-CONFIRM: needs a writable /proc/sys, i.e. enough privilege from containerlab.
sysctl -w net.ipv4.ip_forward=1
sysctl -w net.ipv6.conf.all.forwarding=1

# Bring every segment interface up. Addresses come next, and they are yours.
for i in 1 2 3 4; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Left in place, traffic that should be following this
# lab's routing quietly leaves through eth0, and a wrong mask or a missing
# default route still appears to work. That would defeat the whole lab.
# r1 needs no default route: every segment is directly connected to it.
ip route del default 2>/dev/null || true

# TODO: give each segment interface its gateway address from your VLSM plan.
#   Sales        eth1    ip addr add <gateway>/<prefix> dev eth1
#   Engineering  eth2    ip addr add <gateway>/<prefix> dev eth2
#   Ops          eth3    ip addr add <gateway>/<prefix> dev eth3
#   Guest        eth4    ip addr add <gateway>/<prefix> dev eth4
#
# You can add these live instead, without redeploying:
#   docker exec -it clab-netplus-build-an-addressing-plan-r1 \
#     ip addr add <gateway>/<prefix> dev eth1

# --- IPv6, pre-staged scenery ---------------------------------------------
# The Sales segment is dual stack. IPv6 subnetting is not the exercise here, so
# the /64 and the router advertisement service are done for you. Note the
# contrast with the IPv4 work above: no host-count arithmetic, no block sizes,
# just a /64 per segment.
ip -6 addr add 2001:db8:0:10::1/64 dev eth1
# Do not accept RAs on an interface where we are the router sending them.
sysctl -w net.ipv6.conf.eth1.accept_ra=0

# dnsmasq here does exactly one job: send router advertisements on eth1 so h1
# can autoconfigure. DNS is off (port=0); DHCP and DNS are Module 5.
# `-k` keeps it in the foreground, which is what PID 1 must do or the container
# exits. TO-CONFIRM: flags and RA behaviour of the packaged version.
exec dnsmasq -k --conf-file=/etc/dnsmasq.conf
