#!/bin/sh
# r1 - the router (SOLUTION).
#
# The completed configuration for this node, applied from the reference VLSM
# plan in solution/solution.mdx.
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

# SOLUTION: one gateway address per segment, first usable of each subnet.
ip addr add 10.0.0.1/26 dev eth1     # Sales
ip addr add 10.0.0.65/27 dev eth2    # Engineering
ip addr add 10.0.0.97/28 dev eth3    # Ops
ip addr add 10.0.0.113/29 dev eth4   # Guest
#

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
