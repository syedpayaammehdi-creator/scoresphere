#!/usr/bin/env bash
# One-time setup for an Oracle Cloud Ubuntu VM.
# Run from inside the cloned repo:   sudo bash deploy/oracle-setup.sh
# Safe to re-run (e.g. after a git pull) -- it just restarts the service.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="${SUDO_USER:-ubuntu}"

echo "==> Installing Node.js"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y nodejs iptables-persistent
NODE_BIN="$(command -v node)"
echo "    node $("$NODE_BIN" --version) at $NODE_BIN"

echo "==> Opening port 80 in the VM firewall"
# Oracle's Ubuntu images ship iptables rules that REJECT everything not explicitly
# allowed, on top of the cloud-side security list -- both have to allow port 80.
if ! iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null; then
  iptables -I INPUT -p tcp --dport 80 -j ACCEPT
fi
netfilter-persistent save

echo "==> Installing the stellar-assault service"
cat > /etc/systemd/system/stellar-assault.service <<UNIT
[Unit]
Description=Stellar Assault game + WebSocket server
After=network.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
Environment=PORT=80
ExecStart=$NODE_BIN $APP_DIR/ws-server.js
Restart=always
RestartSec=2
# lets the non-root user bind port 80
AmbientCapabilities=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable stellar-assault
systemctl restart stellar-assault
sleep 1
systemctl --no-pager --lines=5 status stellar-assault || true

echo
echo "Done. Open http://<your VM's public IP>/ in a browser."
echo "To update later:  cd $APP_DIR && git pull && sudo systemctl restart stellar-assault"
echo "Moderation review:  cd $APP_DIR && node tools/mod.js review   (also: log, player, lift, ban, unban)"
echo "Player accounts and moderation records live in $APP_DIR/.data -- back that folder up."
