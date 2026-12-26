#!/bin/sh
# h1 - design floor workstation. Cabled to svc eth1, on 192.168.51.0/24.
#
# This host is a DHCP client and nothing about its network configuration is
# written here: its address, its mask, its default route and its resolver all
# arrive from the server. That is the point of it.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# `dig` lives in bind-tools on Alpine. busybox `ip` has no JSON output (`ip -j`).
# TO-CONFIRM: package names and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils jq bind-tools \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Delete it BEFORE asking for a lease, so the only
# default route this host ends up with is the one DHCP gives it.
ip route del default 2>/dev/null || true

ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# A minimal udhcpc handler. Alpine ships one at
# /usr/share/udhcpc/default.script, but it writes /etc/resolv.conf by creating a
# temp file and renaming it into place, and Docker bind-mounts /etc/resolv.conf,
# so a rename over it fails. Truncating and appending in place does not.
# Nothing here is hard-coded: every value applied below came off the wire.
cat > /udhcpc.script <<'EOS'
#!/bin/sh
case "$1" in
  deconfig)
    ip addr flush dev "$interface"
    ;;
  bound|renew)
    # busybox udhcpc exports `mask` as a prefix length and `subnet` as a dotted
    # mask. Prefer the prefix length; fall back if this build only sets one.
    # TO-CONFIRM on the busybox build in alpine:3.22.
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

# svc has to finish installing dnsmasq before it can answer, so retry for a
# while rather than giving up on the first try.
n=0
while [ $n -lt 6 ]; do
  udhcpc -i eth1 -s /udhcpc.script -n -q -t 4 -T 2 && break
  n=$((n + 1))
  sleep 5
done

# Take the management default out again: some client scripts put one back.
while ip route show default 2>/dev/null | grep -q 'dev eth0'; do
  ip route del default dev eth0 2>/dev/null || break
done

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
