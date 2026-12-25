#!/bin/sh
# h2 - a DHCP client on segment 192.168.70.0/24 (CHALLENGE starting state).
#
# Identical to h1 in every respect except which wire it is on. That is the
# point of having two of them: if one gets a lease and the other does not, the
# difference is the network between them and the server, not the client.
#
#   eth1  up, no address, running a DHCP client that will retry forever
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# alpine:3.22 ships busybox only, whose `ip` has no JSON output (`ip -j`).
# busybox DOES supply udhcpc, the DHCP client used below. bind-tools supplies
# dig. chrony is here for its one-shot client query, not to run a daemon.
# TO-CONFIRM: package names on alpine:3.22 and the boot-time CDN dependency.
apk add --no-cache iproute2 iputils bind-tools jq chrony \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state and bring it up with NO address.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. That management network carries a working DNS
# resolver, so leaving this route in place lets name resolution succeed for
# reasons that have nothing to do with the server you are about to build.
# Everything this host ends up with must arrive over eth1, from DHCP.
ip route del default 2>/dev/null || true

# --- DHCP client plumbing, deliberately NOT part of the puzzle -------------
# Every real operating system ships a DHCP client that applies a lease and
# records what it was given. Alpine's busybox udhcpc needs an event script to
# do either, so this lab supplies one. The exercise is the SERVER side.
#
# Two jobs. First, apply the lease, because a client that does not act on an
# offer has not really got an address. Second, write the entire offer to
# /var/lib/udhcpc.env, so that which options arrived is a durable fact you can
# read back rather than something that scrolled past in a log.
#
# Note how resolv.conf is written: truncated and appended IN PLACE. Docker
# bind mounts /etc/resolv.conf into the container, and the stock busybox
# script writes a temp file and renames it over the target. Renaming over a
# mount point fails, and the resolver then silently never updates. This is a
# container gotcha rather than a networking one, and it is handled here so it
# cannot masquerade as a DNS fault later. TO-CONFIRM in a real deploy.
cat > /usr/local/bin/udhcpc-lab.script <<'SCRIPT'
#!/bin/sh
case "$1" in
  bound|renew)
    ip addr flush dev "$interface"
    # busybox exports `mask` as a prefix length. Every segment here is a /24,
    # so the fallback is safe. TO-CONFIRM the variable name.
    ip addr add "$ip/${mask:-24}" dev "$interface"
    if [ -n "$router" ]; then
      ip route del default 2>/dev/null
      ip route add default via "${router%% *}" dev "$interface"
    fi
    : > /etc/resolv.conf
    if [ -n "$domain" ]; then echo "search $domain" >> /etc/resolv.conf; fi
    for s in $dns; do echo "nameserver $s" >> /etc/resolv.conf; done
    ;;
esac

mkdir -p /var/lib
{
  echo "event=$1"
  echo "interface=$interface"
  echo "ip=$ip"
  echo "mask=$mask"
  echo "subnet=$subnet"
  echo "router=$router"
  echo "dns=$dns"
  echo "domain=$domain"
  echo "ntpsrv=$ntpsrv"
  echo "serverid=$serverid"
  echo "lease=$lease"
} > /var/lib/udhcpc.env
SCRIPT
chmod +x /usr/local/bin/udhcpc-lab.script

# Start with an empty record, so that "no lease yet" reads as an empty file
# rather than as a missing one.
mkdir -p /var/lib
: > /var/lib/udhcpc.env

# `-f` keeps udhcpc in the foreground as PID 1. Without `-n` it keeps
# retrying rather than giving up, which is what lets this host sit patiently
# with no address until a server exists to answer it.
# TO-CONFIRM: udhcpc flags and retry behaviour on alpine:3.22's busybox.
exec udhcpc -i eth1 -f -s /usr/local/bin/udhcpc-lab.script
