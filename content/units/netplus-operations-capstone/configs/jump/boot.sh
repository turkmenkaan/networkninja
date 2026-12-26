#!/bin/sh
# jump - SITE B jump host, 192.168.21.10/24 (boots fully configured).
#
# The jump host is the one way in, and it boots complete because it is the
# fixed point the access half of the spec is written against. It holds the
# SSH client you will probe the managed devices with, and it generates its
# own keypair.
#
# ON THE KEY, because it is a deliberate choice and you should know about it:
# no private key is shipped in this repository. Committing key material into
# curriculum content is a bad habit even when the key is a toy. So this node
# GENERATES a fresh ed25519 keypair on every deploy and prints the public
# half to its own log. Getting that public key onto the managed devices is
# part of the exercise:
#
#   docker exec -it clab-netplus-operations-capstone-jump cat /root/.ssh/id_ed25519.pub
#
# A consequence worth understanding: the keypair changes on every deploy, so
# an authorized_keys line written into a boot script goes stale the moment
# you redeploy. That is a real property of key distribution, not a lab
# artifact, and it is why configuration management exists.
#
# Bind-mount guard: topology.clab.yml checks that /boot.sh itself landed as a
# regular file before running it, because Docker silently creates a missing
# bind source as an empty DIRECTORY and the node would otherwise boot on
# defaults with nothing in the logs.

# openssh supplies the `ssh` client. jq is here because a verification check
# runs on this node.
# TO-CONFIRM: package names on alpine:3.22; `openssh` has no precedent in
# this repo.
apk add --no-cache iproute2 iputils openssh curl jq \
  || { echo "FATAL: package install failed (no route to the Alpine CDN?)"; exit 1; }

ip link set eth1 down
ip addr flush dev eth1
ip addr add 192.168.21.10/24 dev eth1
ip link set eth1 up

# Containerlab attaches eth0 to its own management network AND installs a
# default route out of it. That network reaches every node in the lab, so
# leaving it in place would let this jump host reach management addresses
# without any of your work being involved. Delete it, then install the
# intended default via the Site B gateway.
ip route del default 2>/dev/null || true
ip route add default via 192.168.21.1

# A fresh keypair per deploy, no passphrase, printed for you to install.
# TO-CONFIRM: ssh-keygen flags on alpine:3.22's openssh build.
mkdir -p /root/.ssh
chmod 700 /root/.ssh
if [ ! -f /root/.ssh/id_ed25519 ]; then
  ssh-keygen -q -t ed25519 -N "" -f /root/.ssh/id_ed25519 \
    || echo "WARN: ssh-keygen failed; there is no key to install"
fi
echo "=== jump host public key (install this on r1, r2 and collector) ==="
cat /root/.ssh/id_ed25519.pub 2>/dev/null || echo "(no public key was generated)"
echo "==================================================================="

# This node ships its own logs to the collector too. busybox syslogd
# daemonizes, so it returns immediately.
# TO-CONFIRM: busybox syslogd applet and its -R flag on alpine:3.22.
syslogd -R 192.168.20.10:514 \
  || echo "WARN: busybox syslogd would not start; remote logging from jump is off"

# Nothing else runs here, so PID 1 idles in the foreground.
exec tail -f /dev/null
