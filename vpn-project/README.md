# Multi-Device Secure VPN Management System
### Setup Guide for Azure VM

---

## Project Structure

```
vpn-project/
├── backend/
│   ├── app.py               # Flask app factory
│   ├── extensions.py        # Shared extensions (db, jwt, bcrypt)
│   ├── models.py            # SQLAlchemy models
│   ├── wireguard.py         # WireGuard utilities
│   ├── requirements.txt
│   ├── .env.example
│   └── routes/
│       ├── auth.py          # Register, login, profile
│       ├── devices.py       # Device CRUD + config/QR
│       └── status.py        # Server status, health check
├── frontend/
│   ├── package.json
│   └── src/
│       ├── App.js
│       ├── index.js / index.css
│       ├── utils/
│       │   ├── api.js       # Axios instance
│       │   └── AuthContext.js
│       ├── pages/
│       │   ├── LoginPage.js
│       │   ├── RegisterPage.js
│       │   └── DashboardPage.js
│       └── components/
│           ├── AddDeviceModal.js
│           ├── ConfigModal.js
│           └── QRModal.js
├── scripts/
│   └── setup_azure_vm.sh    # Automated one-shot setup
└── nginx/
    └── vpn-manager.conf
```

---

## Part 1 — Azure VM Setup (Azure Portal)

### Step 1: Create the Virtual Machine

1. Go to **portal.azure.com** → **Virtual Machines** → **Create**
2. Configure:
   - **Image**: Ubuntu Server 22.04 LTS
   - **Size**: Standard_B2s (2 vCPU, 4 GB RAM) — minimum recommended
   - **Authentication**: SSH public key (recommended) or password
   - **Region**: Choose closest to your users
3. Click **Review + Create** → **Create**
4. Note your **Public IP address** once the VM is running

### Step 2: Configure Network Security Group (Firewall)

In Azure Portal → your VM → **Networking** → **Add inbound port rule**:

| Priority | Name        | Port  | Protocol | Action |
|----------|-------------|-------|----------|--------|
| 100      | Allow-SSH   | 22    | TCP      | Allow  |
| 110      | Allow-HTTP  | 80    | TCP      | Allow  |
| 120      | Allow-HTTPS | 443   | TCP      | Allow  |
| 130      | Allow-WG    | 51820 | UDP      | Allow  |

> **Important**: The WireGuard port (51820/UDP) MUST be open in Azure NSG,
> otherwise VPN clients will not connect even if UFW is configured correctly.

### Step 3: Connect to the VM

```bash
ssh azureuser@YOUR_VM_PUBLIC_IP
# Or with key file:
ssh -i ~/.ssh/your-key.pem azureuser@YOUR_VM_PUBLIC_IP
```

---

## Part 2 — Automated Setup (Recommended)

### Step 4: Upload project files to VM

From your local machine:
```bash
# Create an archive of the project
tar -czf vpn-project.tar.gz vpn-project/

# Upload to VM
scp vpn-project.tar.gz azureuser@YOUR_VM_IP:/tmp/

# On the VM — extract
ssh azureuser@YOUR_VM_IP
cd /tmp && tar -xzf vpn-project.tar.gz
```

### Step 5: Run the setup script

```bash
sudo bash /tmp/vpn-project/scripts/setup_azure_vm.sh
```

This script will automatically:
- Install WireGuard, PostgreSQL, Python, Node.js, Nginx
- Generate WireGuard server keys
- Set up the PostgreSQL database with a random password
- Create Python virtual environment and install dependencies
- Write `.env` with all generated secrets
- Build the React frontend
- Configure Nginx as a reverse proxy
- Set up UFW firewall rules
- Start all services

At the end it prints your dashboard URL, WireGuard public key, and DB credentials.

---

## Part 3 — Manual Setup (Step by Step)

Use this if you prefer to understand each step or the script fails.

### Step 6: Update system

```bash
sudo apt-get update && sudo apt-get upgrade -y
```

### Step 7: Install all packages

```bash
sudo apt-get install -y \
  wireguard wireguard-tools \
  postgresql postgresql-contrib \
  python3 python3-pip python3-venv \
  nginx nodejs npm ufw curl
```

### Step 8: Enable IP forwarding

```bash
sudo sed -i 's/#net.ipv4.ip_forward=1/net.ipv4.ip_forward=1/' /etc/sysctl.conf
sudo sysctl -p
```

### Step 9: Generate WireGuard server keys

```bash
sudo mkdir -p /etc/wireguard
sudo chmod 700 /etc/wireguard

# Generate private key, derive public key
wg genkey | sudo tee /etc/wireguard/server_private.key | \
  wg pubkey | sudo tee /etc/wireguard/server_public.key

sudo chmod 600 /etc/wireguard/server_private.key
```

### Step 10: Create WireGuard server config

```bash
# Get your network interface name
ip route | awk '/default/ {print $5}'   # usually eth0 on Azure

# Get your server private key
sudo cat /etc/wireguard/server_private.key

sudo nano /etc/wireguard/wg0.conf
```

Paste (replace `eth0` with your interface and the private key):
```ini
[Interface]
Address = 10.8.0.1/24
ListenPort = 51820
PrivateKey = <YOUR_SERVER_PRIVATE_KEY>

PostUp   = iptables -A FORWARD -i wg0 -j ACCEPT; iptables -A FORWARD -o wg0 -j ACCEPT; iptables -t nat -A POSTROUTING -o eth0 -j MASQUERADE
PostDown = iptables -D FORWARD -i wg0 -j ACCEPT; iptables -D FORWARD -o wg0 -j ACCEPT; iptables -t nat -D POSTROUTING -o eth0 -j MASQUERADE
```

```bash
sudo chmod 600 /etc/wireguard/wg0.conf

# Enable and start WireGuard
sudo systemctl enable wg-quick@wg0
sudo systemctl start  wg-quick@wg0

# Verify it's running
sudo wg show
```

### Step 11: Set up PostgreSQL

```bash
sudo systemctl start postgresql

sudo -u postgres psql << 'EOF'
CREATE USER vpnuser WITH PASSWORD 'StrongPassword123!';
CREATE DATABASE vpndb OWNER vpnuser;
GRANT ALL PRIVILEGES ON DATABASE vpndb TO vpnuser;
\q
EOF
```

### Step 12: Deploy backend

```bash
sudo mkdir -p /opt/vpn-app
sudo cp -r /tmp/vpn-project/backend/* /opt/vpn-app/

# Create virtual environment
sudo python3 -m venv /opt/vpn-app/venv
sudo /opt/vpn-app/venv/bin/pip install -r /opt/vpn-app/requirements.txt

# Create .env (copy from example and fill in values)
sudo cp /opt/vpn-app/.env.example /opt/vpn-app/.env
sudo nano /opt/vpn-app/.env
```

Fill in these values in `.env`:
```
SECRET_KEY=<run: openssl rand -hex 32>
JWT_SECRET_KEY=<run: openssl rand -hex 32>
DATABASE_URL=postgresql://vpnuser:StrongPassword123!@localhost:5432/vpndb
WG_SERVER_PUBLIC_IP=<YOUR_AZURE_VM_PUBLIC_IP>
```

### Step 13: Create Gunicorn systemd service

```bash
sudo nano /etc/systemd/system/vpn-backend.service
```

```ini
[Unit]
Description=VPN Management Backend
After=network.target postgresql.service

[Service]
User=root
WorkingDirectory=/opt/vpn-app
EnvironmentFile=/opt/vpn-app/.env
ExecStart=/opt/vpn-app/venv/bin/gunicorn -w 2 -b 127.0.0.1:5000 "app:create_app()" --timeout 60
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable vpn-backend
sudo systemctl start  vpn-backend

# Check it's running
sudo systemctl status vpn-backend
```

### Step 14: Build and deploy React frontend

```bash
cd /tmp/vpn-project/frontend

# Set API URL to your VM's IP
REACT_APP_API_URL="http://YOUR_VM_IP/api" npm install
REACT_APP_API_URL="http://YOUR_VM_IP/api" npm run build

sudo cp -r build/* /var/www/html/
```

### Step 15: Configure Nginx

```bash
sudo cp /tmp/vpn-project/nginx/vpn-manager.conf /etc/nginx/sites-available/vpn-manager

# Edit and replace YOUR_AZURE_VM_IP with your actual IP
sudo nano /etc/nginx/sites-available/vpn-manager

sudo ln -s /etc/nginx/sites-available/vpn-manager /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default

sudo nginx -t           # Test config
sudo systemctl restart nginx
```

### Step 16: Configure UFW firewall

```bash
sudo ufw allow ssh
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 51820/udp
sudo ufw --force enable
sudo ufw status
```

---

## Part 4 — Verification

### Check all services are running

```bash
sudo systemctl status wg-quick@wg0    # WireGuard
sudo systemctl status postgresql       # Database
sudo systemctl status vpn-backend      # Flask API
sudo systemctl status nginx            # Web server
```

### Test the API

```bash
curl http://YOUR_VM_IP/api/health
# Expected: {"status": "ok"}
```

### Check WireGuard status

```bash
sudo wg show
```

---

## Part 5 — Using the Application

### Register & Login
1. Open `http://YOUR_VM_IP` in your browser
2. Click **Register** and create an account
3. Log in with your credentials

### Add a Device
1. Click **Add Device** on the dashboard
2. Enter a device name (e.g., "My Laptop")
3. **Save the generated config immediately** — the private key is shown only once
4. Click **Download .conf** to save the WireGuard configuration file

### Connect from Windows/macOS/Linux
1. Install WireGuard from https://www.wireguard.com/install/
2. Open WireGuard → **Import tunnel from file**
3. Select the downloaded `.conf` file
4. Toggle the tunnel **On**

### Connect from Android/iOS
1. Install the WireGuard app from Play Store / App Store
2. On the dashboard, click the **QR** button for your device
3. In the WireGuard app, tap **+** → **Scan from QR code**
4. Scan the QR code displayed

---

## Part 6 — Troubleshooting

| Problem | Fix |
|---------|-----|
| VPN connects but no internet | Check iptables/PostUp rules and IP forwarding |
| `wg show` shows no peers | Device not registered, or wrong server IP in config |
| Backend 500 errors | `sudo journalctl -u vpn-backend -n 50` |
| Nginx 502 Bad Gateway | Backend not running: `sudo systemctl start vpn-backend` |
| Can't reach port 80 | Check Azure NSG inbound rules |
| Can't connect VPN | Check Azure NSG has 51820/UDP open |

### Useful diagnostic commands

```bash
# Live backend logs
sudo journalctl -u vpn-backend -f

# WireGuard live peer stats
sudo watch -n 2 wg show

# Check database connection
sudo -u postgres psql -d vpndb -c "\dt"

# Restart everything
sudo systemctl restart vpn-backend nginx wg-quick@wg0
```

---

## Part 7 — Security Checklist

- [ ] Azure NSG: only required ports open (22, 80, 443, 51820/UDP)
- [ ] `.env` file permissions: `chmod 600 /opt/vpn-app/.env`
- [ ] WireGuard keys: `chmod 600 /etc/wireguard/*.key`
- [ ] Change default PostgreSQL password if set manually
- [ ] Consider adding SSL/TLS via Certbot for HTTPS
- [ ] Disable password SSH auth, use key-based auth only

### Add HTTPS with Let's Encrypt (optional but recommended)

```bash
sudo apt install certbot python3-certbot-nginx -y

# Replace yourdomain.com with your actual domain (or use --register-unsafely-with-ip for IP)
sudo certbot --nginx -d yourdomain.com

# Auto-renew
sudo systemctl enable certbot.timer
```

---

## API Reference

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | /api/auth/register | No | Create account |
| POST | /api/auth/login | No | Login, get JWT |
| GET | /api/auth/me | JWT | Get profile |
| GET | /api/devices | JWT | List devices |
| POST | /api/devices | JWT | Register device |
| DELETE | /api/devices/:id | JWT | Remove device |
| GET | /api/devices/:id/config | JWT | Download .conf (rotates keys) |
| GET | /api/devices/:id/qr | JWT | Get QR code (rotates keys) |
| GET | /api/status | JWT | Server status |
| GET | /api/health | No | Health check |
