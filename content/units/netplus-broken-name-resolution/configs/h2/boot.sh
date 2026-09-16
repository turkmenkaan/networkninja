#!/bin/sh
# h2 - warehouse office laptop. Cabled to svc eth2, on 192.168.52.0/24.
#
# A DHCP client, exactly like h1. Nothing about its addressing is written here.
#
# ===========================================================================
# STAGED BEHAVIOUR, STATED OPENLY: the 169.254 fallback at the bottom of this
# script is NOT something Linux does on its own.
#
# On Windows, a client that gets no DHCP reply self-assigns a 169.254.x.x/16
# address (APIPA, RFC 3927 link-local), and "my machine has a 169.254 address"
# is one of the most recognisable symptoms on the Network+ exam. Linux does not
# do this. busybox `udhcpc` simply gives up and leaves the interface with no
# address at all, which produces the same outage with a much less legible
# symptom.
#
# So this script reproduces the Windows symptom deliberately: if udhcpc fails,
# it assigns a link-local address itself. That is staging, not a fault, and
# nothing you do to it will fix the ticket. The fault is on the server.
# ===========================================================================
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq bind-tools \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. Delete it BEFORE asking for a lease, so the only
# default route this host ends up with is the one DHCP gives it.
ip route del default 2>/dev/null || true

ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# The same minimal udhcpc handler h1 uses. See configs/h1/boot.sh for why this
# is here rather than Alpine's packaged default.script.
cat > /udhcpc.script <<'EOS'
#!/bin/sh
case "$1" in
  deconfig)
    ip addr flush dev "$interface"
    ;;
  bound|renew)
    # TO-CONFIRM on the busybox build in alpine:3.22.
    pfx="$mask"
    [ -z "$pfx" ] && pfx="$subnet"
    ip addr flush dev "$interface"
    ip addr add "$ip/$pfx" dev "$interface"
    ip link set "$interface" up
    for r in $router; do
      ip route add default via "$r" dev "$interface" 2>/dev/null
    done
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
# while rather than giving up on the first try. Because this node currently
# never gets a lease, this loop runs to the end of its patience every boot,
# which is why h2 takes about a minute to settle.
n=0
while [ $n -lt 6 ]; do
  udhcpc -i eth1 -s /udhcpc.script -n -q -t 4 -T 2 && break
  n=$((n + 1))
  sleep 5
done

# See the staged-behaviour note at the top of this file. This is what a Windows
# client would have done for itself.
if ! ip -4 addr show dev eth1 2>/dev/null | grep -q 'inet '; then
  ip addr add 169.254.52.77/16 dev eth1
fi

# Take the management default out again: some client scripts put one back.
while ip route show default 2>/dev/null | grep -q 'dev eth0'; do
  ip route del default dev eth0 2>/dev/null || break
done

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
