#!/bin/sh
# svc - the services host, 192.168.60.10/24 (SOLUTION).
#
# Addressing as shipped, plus the two things the starting state left out:
# chronyd is started, and dnsmasq now has a configuration file that says what
# to serve. The DHCP and DNS answers all live in solution/svc/dnsmasq.conf;
# the time answers live in solution/svc/chrony.conf.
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

if [ ! -f /etc/chrony/chrony.conf ]; then
  echo "FATAL: /etc/chrony/chrony.conf is not a regular file. The bind mount"
  echo "did not land - see the note above."
  exit 1
fi

apk add --no-cache iproute2 iputils bind-tools jq dnsmasq chrony \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.60.10/24 dev eth1
ip link set eth1 up

ip route del default 2>/dev/null || true
ip route add default via 192.168.60.1

# chronyd needs somewhere to keep its drift file.
mkdir -p /var/lib/chrony

# Start the time server FIRST, in the background. chronyd daemonizes by
# default, so it does not need to be PID 1 and must not be: dnsmasq is the
# process that has to stay in the foreground to keep the container alive.
# TO-CONFIRM: chronyd flags on alpine:3.22, and whether it starts cleanly
# without a writable RTC.
chronyd -f /etc/chrony/chrony.conf \
  || echo "WARNING: chronyd failed to start; objective 6 will fail."

# dnsmasq in the foreground as PID 1, now serving DHCP for both client
# scopes, DNS for lab.example, and the options that point clients at both.
exec dnsmasq -k --conf-file=/etc/dnsmasq.conf
