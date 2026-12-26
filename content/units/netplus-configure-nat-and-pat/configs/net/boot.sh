#!/bin/sh
# net - "the internet" (fully configured, nothing to do here).
#
# This node is the whole reason NAT exists. Read its routing table after boot:
# one connected route for 203.0.113.0/24 and NOTHING else. No default route, no
# route toward 192.168.0.0/16, no way at all to deliver a packet to a private
# address. That is not a lab simplification, it is how the real internet treats
# RFC 1918 space, and it means every packet from inside that gets an answer got
# one because the gateway translated it.
#
# net also runs a web server with a CGI script that reports the address it saw
# a request arrive from. That is the mirror the lab holds up to h1.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# busybox-extras carries the `httpd` applet on Alpine; the base busybox does
# not. TO-CONFIRM the package and applet names, and CGI support.
apk add --no-cache iproute2 iputils jq curl busybox-extras \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

# Reset the interface to a known state, then address it.
ip link set eth1 down
ip addr flush dev eth1
ip link set eth1 up
ip addr add 203.0.113.10/24 dev eth1

# Delete containerlab's management default route and DO NOT replace it. net is
# deliberately left with only its connected route. If you give this node a
# default route back toward gw, the negative objective stops meaning anything:
# the inside would become reachable by plain routing and the lab would pass
# without a single translation happening.
ip route del default 2>/dev/null || true

# One line of content so it is unmistakable in a terminal.
mkdir -p /www/cgi-bin
echo 'net: you have reached the outside world at 203.0.113.10' > /www/index.html

# The mirror. busybox httpd sets REMOTE_ADDR to the source address of the TCP
# connection, so this hands back whatever address the request APPEARED to come
# from. Fetch it from h1 and you are asking the internet "who do you think I
# am?". TO-CONFIRM: CGI support and the REMOTE_ADDR variable in this build.
cat > /www/cgi-bin/whoami <<'EOF'
#!/bin/sh
echo "Content-type: text/plain"
echo ""
echo "$REMOTE_ADDR"
EOF
chmod +x /www/cgi-bin/whoami

# `-f` keeps httpd in the foreground, which is what PID 1 must do or the
# container exits. TO-CONFIRM the applet name: if this fails with "httpd: not
# found", try `exec busybox-extras httpd -f -p 80 -h /www` instead.
exec httpd -f -p 80 -h /www
