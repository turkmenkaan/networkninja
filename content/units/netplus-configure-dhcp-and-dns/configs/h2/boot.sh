#!/bin/sh
# h2 - a DHCP client (GUIDED starting state).
#
# This node is the DHCP client that ends up with the MAC reservation, so it stops taking a pool address and starts taking one specific address.
#
# It has NO address, NO gateway and NO resolver of its own. Everything it ends
# up with has to arrive from svc in a DHCP ACK, which means this node boots
# broken and STAYS broken until you configure the server. That is not a bug in
# the lab, it is the first thing the lab shows you.
#
# Its segment is 192.168.52.0/24, facing svc eth2.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# bind-tools is `dig`. tcpdump is here so you can watch DORA on the wire from
# the client side, which is where the interesting half happens: this host
# sends its first packet with no address at all.
# NOTE: the DHCP CLIENT is busybox `udhcpc`, already in the base image. None
# of these packages provide it.
# TO-CONFIRM: package names, the boot-time CDN dependency, and that installing
# iproute2 does not shadow busybox's udhcpc.
apk add --no-cache iproute2 iputils jq bind-tools tcpdump \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset eth1 to a known state and bring it UP but leave it with no address.
# A DHCP client needs a live link and nothing else: it sends its DISCOVER from
# 0.0.0.0 to 255.255.255.255, which is the whole trick of the protocol.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Deleted AFTER apk add, which needs it. In THIS lab
# it would be doubly poisonous: it gives the client a way off its segment
# without the option-3 default route you are supposed to hand out, and
# Docker's /etc/resolv.conf would answer names that dnsmasq never served.
# Objective `no-management-leak` exists to catch it.
ip route del default 2>/dev/null || true

# busybox udhcpc configures NOTHING itself. It runs a handler script on every
# lease event, and that handler is what applies the address, installs the
# option-3 default route and rewrites /etc/resolv.conf from option 6. Without
# one, a perfectly good lease lands and changes nothing on this host.
#
# Alpine ships a handler at /usr/share/udhcpc/default.script, but it writes
# /etc/resolv.conf by creating a temp file and renaming it into place. Docker
# bind-mounts /etc/resolv.conf as a single file, and renaming over a bind mount
# fails with EBUSY, so the resolver DHCP handed out would never be applied and
# the two dig objectives would fail for a reason that has nothing to do with
# your configuration. This handler truncates and appends in place instead, and
# matches the one netplus-broken-name-resolution uses.
# TO-CONFIRM: that /etc/resolv.conf really is writable in place here, and that
# this busybox build exports `mask` as a prefix length (the handler falls back
# to `subnet` if it does not).
cat > /udhcpc.script <<'EOS'
#!/bin/sh
case "$1" in
  deconfig)
    ip addr flush dev "$interface"
    ;;
  bound|renew)
    pfx="$mask"
    [ -z "$pfx" ] && pfx="$subnet"
    ip addr flush dev "$interface"
    ip addr add "$ip/$pfx" dev "$interface"
    ip link set "$interface" up
    # Option 3, the default gateway.
    for r in $router; do
      ip route add default via "$r" dev "$interface" 2>/dev/null
    done
    # Option 6, the resolvers, and option 15, the domain name.
    : > /etc/resolv.conf
    [ -n "$domain" ] && echo "search $domain" >> /etc/resolv.conf
    for d in $dns; do
      echo "nameserver $d" >> /etc/resolv.conf
    done
    ;;
esac
exit 0
EOS
chmod +x /udhcpc.script

# Docker writes its own /etc/resolv.conf into every container. Left in place it
# would answer names that dnsmasq never served, so a lab with no working DHCP
# could still look like it resolves. Empty it now: until a lease arrives, this
# client genuinely cannot resolve anything, which is what the lab is showing you.
: > /etc/resolv.conf

# PID 1 has to stay in the foreground or the container exits, and here PID 1 is
# the DHCP client itself.
#   -i eth1   the interface to configure
#   -f        foreground
#   -s        the handler written above
# No `-n`, so it does NOT give up when nobody answers: it keeps retrying, which
# means the moment your scope goes live on svc this client picks up a lease on
# its own with no help from you.
# TO-CONFIRM: udhcpc flags on this busybox build.
exec udhcpc -i eth1 -f -s /udhcpc.script
