#!/bin/bash
# =============================================================================
# setup_azure_vm.sh
# One-shot setup script for the Multi-Device Secure VPN Management System
# Run as root on a fresh Ubuntu 22.04 Azure VM
#
# Usage:
#   chmod +x setup_azure_vm.sh
#   sudo ./setup_azure_vm.sh
# =============================================================================

set -euo pipefail

# ── Colour helpers ─────────────────────────────────────────────────────────
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }

# ── Detect public IP ───────────────────────────────────────────────────────
PUBLIC_IP=$(curl -s https://api.ipify.org || curl -s https://ifconfig.me)
[ -z "$PUBLIC_IP" ] && error "Could not detect public IP. Set it manually in /etc/wireguard/env."
info "Detected public IP: $PUBLIC_IP"

# ── Variables (edit if needed) ─────────────────────────────────────────────
DB_USER="vpnuser"
DB_PASS="$(openssl rand -hex 16)"
DB_NAME="vpndb"
WG_PORT=51820
WG_IFACE="wg0"
WG_SUBNET="10.8.0.0/24"
WG_SERVER_IP="10.8.0.1"
APP_DIR="/opt/vpn-app"
VENV_DIR="$APP_DIR/venv"

# ═══════════════════════════════════════════════════════════════════════════
# 1. System updates
# ═══════════════════════════════════════════════════════════════════════════
info "Updating system packages…"
apt-get update -qq && apt-get upgrade -y -qq

# ═══════════════════════════════════════════════════════════════════════════
# 2. Install dependencies
# ═══════════════════════════════════════════════════════════════════════════
info "Installing dependencies…"
apt-get install -y -qq \
  wireguard wireguard-tools \
  postgresql postgresql-contrib \
  python3 python3-pip python3-venv \
  nginx \
  nodejs npm \
  ufw curl git unzip iptables-persistent

# ═══════════════════════════════════════════════════════════════════════════
# 3. Enable IP forwarding
# ═══════════════════════════════════════════════════════════════════════════
info "Enabling IP forwarding…"
sed -i 's/#net.ipv4.ip_forward=1/net.ipv4.ip_forward=1/' /etc/sysctl.conf
sysctl -p -q

# ═══════════════════════════════════════════════════════════════════════════
# 4. WireGuard server setup
# ═══════════════════════════════════════════════════════════════════════════
info "Generating WireGuard server keys…"
mkdir -p /etc/wireguard
chmod 700 /etc/wireguard

# Generate server key pair
wg genkey | tee /etc/wireguard/server_private.key | wg pubkey > /etc/wireguard/server_public.key
chmod 600 /etc/wireguard/server_private.key /etc/wireguard/server_public.key

SERVER_PRIVATE=$(cat /etc/wireguard/server_private.key)
SERVER_PUBLIC=$(cat /etc/wireguard/server_public.key)

# Detect primary network interface
NET_IFACE=$(ip route | awk '/default/ {print $5}' | head -1)
[ -z "$NET_IFACE" ] && NET_IFACE="eth0"
info "Network interface: $NET_IFACE"

# Write wg0.conf
cat > /etc/wireguard/wg0.conf << WGCONF
[Interface]
Address = ${WG_SERVER_IP}/24
ListenPort = ${WG_PORT}
PrivateKey = ${SERVER_PRIVATE}

# NAT rules — route VPN traffic through primary interface
PostUp   = iptables -A FORWARD -i ${WG_IFACE} -j ACCEPT; iptables -A FORWARD -o ${WG_IFACE} -j ACCEPT; iptables -t nat -A POSTROUTING -o ${NET_IFACE} -j MASQUERADE
PostDown = iptables -D FORWARD -i ${WG_IFACE} -j ACCEPT; iptables -D FORWARD -o ${WG_IFACE} -j ACCEPT; iptables -t nat -D POSTROUTING -o ${NET_IFACE} -j MASQUERADE
WGCONF

chmod 600 /etc/wireguard/wg0.conf

# Enable and start WireGuard
systemctl enable wg-quick@wg0
systemctl start  wg-quick@wg0
info "WireGuard server started. Public key: $SERVER_PUBLIC"

# ═══════════════════════════════════════════════════════════════════════════
# 5. PostgreSQL setup
# ═══════════════════════════════════════════════════════════════════════════
info "Setting up PostgreSQL…"
systemctl enable postgresql
systemctl start  postgresql

sudo -u postgres psql -q << PSQL
CREATE USER ${DB_USER} WITH PASSWORD '${DB_PASS}';
CREATE DATABASE ${DB_NAME} OWNER ${DB_USER};
GRANT ALL PRIVILEGES ON DATABASE ${DB_NAME} TO ${DB_USER};
PSQL
info "PostgreSQL database '${DB_NAME}' created."

# ═══════════════════════════════════════════════════════════════════════════
# 6. Python backend setup
# ═══════════════════════════════════════════════════════════════════════════
info "Setting up Python backend…"
mkdir -p $APP_DIR
cp -r /tmp/vpn-project/backend/* $APP_DIR/ 2>/dev/null || true

python3 -m venv $VENV_DIR
$VENV_DIR/bin/pip install -q --upgrade pip
$VENV_DIR/bin/pip install -q -r $APP_DIR/requirements.txt

# Generate secrets
SECRET_KEY=$(openssl rand -hex 32)
JWT_SECRET=$(openssl rand -hex 32)

# Write .env
cat > $APP_DIR/.env << ENV
FLASK_ENV=production
SECRET_KEY=${SECRET_KEY}
JWT_SECRET_KEY=${JWT_SECRET}
DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@localhost:5432/${DB_NAME}
WG_INTERFACE=${WG_IFACE}
WG_SERVER_PUBLIC_IP=${PUBLIC_IP}
WG_SERVER_PORT=${WG_PORT}
WG_SERVER_PRIVATE_KEY_PATH=/etc/wireguard/server_private.key
WG_SERVER_PUBLIC_KEY_PATH=/etc/wireguard/server_public.key
WG_CONFIG_PATH=/etc/wireguard/wg0.conf
WG_VPN_SUBNET=${WG_SUBNET}
WG_DNS=8.8.8.8
FRONTEND_URL=http://${PUBLIC_IP}
ENV

chmod 600 $APP_DIR/.env

# ═══════════════════════════════════════════════════════════════════════════
# 7. Gunicorn systemd service
# ═══════════════════════════════════════════════════════════════════════════
info "Creating Gunicorn systemd service…"
cat > /etc/systemd/system/vpn-backend.service << SERVICE
[Unit]
Description=VPN Management Backend (Gunicorn)
After=network.target postgresql.service

[Service]
User=root
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
ExecStart=${VENV_DIR}/bin/gunicorn -w 2 -b 127.0.0.1:5000 "app:create_app()" --timeout 60
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
SERVICE

systemctl daemon-reload
systemctl enable vpn-backend
systemctl start  vpn-backend
info "Backend service started."

# ═══════════════════════════════════════════════════════════════════════════
# 8. React frontend build
# ═══════════════════════════════════════════════════════════════════════════
info "Building React frontend…"
FRONTEND_DIR="/tmp/vpn-project/frontend"
if [ -d "$FRONTEND_DIR" ]; then
  cd $FRONTEND_DIR
  REACT_APP_API_URL="http://${PUBLIC_IP}/api" npm install -q
  REACT_APP_API_URL="http://${PUBLIC_IP}/api" npm run build -q
  cp -r build/* /var/www/html/
  info "Frontend build deployed to /var/www/html/"
else
  warn "Frontend source not found at $FRONTEND_DIR. Copy manually and build."
fi

# ═══════════════════════════════════════════════════════════════════════════
# 9. Nginx configuration
# ═══════════════════════════════════════════════════════════════════════════
info "Configuring Nginx…"
cat > /etc/nginx/sites-available/vpn-manager << NGINX
server {
    listen 80;
    server_name ${PUBLIC_IP} _;

    # React frontend
    root /var/www/html;
    index index.html;

    # API proxy → Gunicorn
    location /api/ {
        proxy_pass         http://127.0.0.1:5000;
        proxy_set_header   Host              \$host;
        proxy_set_header   X-Real-IP         \$remote_addr;
        proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
        proxy_read_timeout 60s;
    }

    # React SPA fallback
    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
NGINX

ln -sf /etc/nginx/sites-available/vpn-manager /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl restart nginx
info "Nginx configured."

# ═══════════════════════════════════════════════════════════════════════════
# 10. UFW firewall rules
# ═══════════════════════════════════════════════════════════════════════════
info "Configuring firewall…"
ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow ssh
ufw allow 80/tcp    # HTTP
ufw allow 443/tcp   # HTTPS (for future SSL)
ufw allow ${WG_PORT}/udp   # WireGuard
ufw --force enable
info "Firewall configured."

# ═══════════════════════════════════════════════════════════════════════════
# 11. Print summary
# ═══════════════════════════════════════════════════════════════════════════
echo ""
echo -e "${GREEN}════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}  VPN Management System — Setup Complete!${NC}"
echo -e "${GREEN}════════════════════════════════════════════════════${NC}"
echo ""
echo "  Dashboard URL  : http://${PUBLIC_IP}"
echo "  API URL        : http://${PUBLIC_IP}/api"
echo "  WireGuard Port : ${WG_PORT}/UDP"
echo "  Server Pub Key : ${SERVER_PUBLIC}"
echo ""
echo "  DB User  : ${DB_USER}"
echo "  DB Pass  : ${DB_PASS}   ← save this!"
echo "  DB Name  : ${DB_NAME}"
echo ""
echo -e "${YELLOW}  Azure Portal: open inbound port 51820/UDP${NC}"
echo -e "${YELLOW}  Azure Portal: open inbound port 80/TCP${NC}"
echo ""
echo "  Credentials saved to: ${APP_DIR}/.env"
echo ""
