#!/bin/sh
# r1 - the router (SOLUTION).
#
# Addressing as shipped, plus the one thing this router has to do that a
# router does not do by default: carry DHCP across a broadcast boundary.
#
# A DISCOVER is a broadcast. Broadcasts stop at the router, which is the
# correct behaviour and also the reason a client on 192.168.70.0/24 will never
# hear a server on 192.168.60.0/24 no matter how well that server is
# configured. A relay agent is the fix: r1 listens for those broadcasts, and
# re-sends each one as a UNICAST to the real server, stamped with the address
# of the interface it arrived on.
#
# That stamp is the load-bearing part. It lands in the request's giaddr field,
# and it is the only thing that tells the server which of its scopes the
# client belongs to. Strip it and the server has a valid request from an
# unknown subnet and nothing sensible to answer with.
#
# TO-CONFIRM: dnsmasq's relay mode has never been run in this environment.
# See the TO-CONFIRM block in topology.clab.yml, item 3.

apk add --no-cache iproute2 iputils bind-tools jq dnsmasq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

sysctl -w net.ipv4.ip_forward=1

for i in 1 2 3 4; do
  ip link set eth$i down
  ip addr flush dev eth$i
  ip link set eth$i up
done

ip addr add 192.168.60.1/24 dev eth1
ip addr add 192.168.61.1/24 dev eth2
ip addr add 192.168.70.1/24 dev eth3
ip addr add 192.168.71.1/24 dev eth4

ip route del default 2>/dev/null || true

# Write the relay configuration. One line per client-facing segment.
#
# The syntax is dhcp-relay=<local address>,<server address>. The local address
# does two jobs at once: it picks which interface to listen on, and it becomes
# the giaddr stamp on every request forwarded from that interface. Those two
# facts being the same value is why the server can map a request back to a
# scope without being told anything else.
#
# eth1 is absent on purpose. svc is directly attached there and hears those
# broadcasts itself; relaying a segment back to a server that already sits on
# it would duplicate every request.
#
# eth4 is present even though app is statically addressed, so that the
# reservation for app is actually reachable rather than merely written down.
cat > /etc/dnsmasq.conf <<'CONF'
# r1 is a DHCP RELAY only. It is not a DHCP server and must not become one:
# the lab has exactly one server, on svc.
#
# port=0 turns dnsmasq's DNS service off. Without it this node would start
# answering DNS on every interface, quietly competing with the real resolver.
port=0

dhcp-relay=192.168.61.1,192.168.60.10
dhcp-relay=192.168.70.1,192.168.60.10
dhcp-relay=192.168.71.1,192.168.60.10

log-dhcp
CONF

# dnsmasq in the foreground as PID 1, relaying and nothing else.
exec dnsmasq -k --conf-file=/etc/dnsmasq.conf
