#!/bin/sh
# h2 - warehouse office laptop (SOLUTION). Cabled to svc eth2, 192.168.52.0/24.
#
# One difference from configs/h2/boot.sh: the staged 169.254 fallback is gone.
#
# That fallback was never a fault. It existed only to reproduce, on Linux, the
# APIPA symptom a Windows client would have shown, because Linux does not
# self-assign a link-local address when DHCP fails: busybox `udhcpc` just leaves
# the interface bare. With the scope on svc widened, h2 gets a real lease and
# the fallback would never fire anyway. It is removed here so that the end state
# is unambiguous: if anything goes wrong after the fix, this node ends up with
# NO address, which fails loudly, rather than with a link-local address that
# looks like the original symptom coming back.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

apk add --no-cache iproute2 iputils jq bind-tools \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip route del default 2>/dev/null || true

ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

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

n=0
while [ $n -lt 6 ]; do
  udhcpc -i eth1 -s /udhcpc.script -n -q -t 4 -T 2 && break
  n=$((n + 1))
  sleep 5
done

while ip route show default 2>/dev/null | grep -q 'dev eth0'; do
  ip route del default dev eth0 2>/dev/null || break
done

# PID 1 has to stay in the foreground or the container exits.
exec tail -f /dev/null
