# Deploying Squib

Squib is designed to live in **`/SOURCE`** on a minimal Linux VM. Two supported
models: **Docker** (recommended, fully portable) and **bare-metal + systemd**.

The code is self-contained — no external database, no build tooling at runtime
(it compiles to plain JS). It only needs Node and the system `ping` binary.

---

## 1. The VM (ESXi)

Spin up a minimal Linux guest. Any of these is fine:

- **Debian 12** (netinst, minimal) — recommended
- Ubuntu Server 24.04 (minimal)
- Alma/Rocky 9

Suggested size: **1 vCPU, 1 GB RAM, 10 GB disk**. It's a light workload; the DB
is the only thing that grows, and samples are pruned to the last 500 per host.

Networking matters: the VM pings whatever its network can reach. Put it on the
VLAN(s) holding the devices you want to monitor (this is also the seam where a
future remote-probe agent would slot in for segments the VM can't see).

Open the firewall for the dashboard port (default **4180**):

```bash
sudo ufw allow 4180/tcp        # Debian/Ubuntu
# or: sudo firewall-cmd --add-port=4180/tcp --permanent && sudo firewall-cmd --reload
```

---

## 2. Put the code in `/SOURCE`

```bash
sudo mkdir -p /SOURCE
sudo chown "$USER":"$USER" /SOURCE
# then copy the project in, e.g. from your machine:
#   rsync -av --exclude node_modules --exclude data --exclude dist ./squib/ user@vm:/SOURCE/
# or clone from your git remote into /SOURCE
```

---

## 3a. Deploy with Docker (recommended)

Install Docker Engine + compose plugin (Debian/Ubuntu):

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"   # re-login after this
```

Build and run:

```bash
cd /SOURCE
docker compose up -d --build
docker compose logs -f
```

Open `http://<vm-ip>:4180`.

- The SQLite DB persists in the named volume `squib-data` across restarts.
- ICMP from inside the container is enabled via `cap_add: [NET_RAW]` (already in
  `docker-compose.yml`).
- For a clean production fleet, remove the `DEMO_SEED=1` line from
  `docker-compose.yml` before first run, then add hosts via the UI / CSV import.
- To set the alert webhook without the UI, uncomment `WEBHOOK_URL` in the compose
  file.

Update later:

```bash
cd /SOURCE && git pull && docker compose up -d --build
```

---

## 3b. Deploy bare-metal (systemd)

Install Node 22.5+ (Squib uses the built-in `node:sqlite`):

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo bash -
sudo apt-get install -y nodejs iputils-ping
```

Build:

```bash
cd /SOURCE
npm ci
npm run build           # compiles src/ -> dist/
```

Install the service:

```bash
sudo useradd --system --no-create-home squib || true
sudo mkdir -p /SOURCE/data && sudo chown -R squib:squib /SOURCE/data
sudo cp /SOURCE/deploy/squib.service /etc/systemd/system/squib.service
sudo systemctl daemon-reload
sudo systemctl enable --now squib
sudo systemctl status squib
```

The unit grants `CAP_NET_RAW` so ICMP works without running as root. Config lives
in the unit's `Environment=` lines (or point `EnvironmentFile=` at `/SOURCE/.env`).

---

## 4. Configuration

All via environment variables — see `.env.example`. Key ones:

| Var | Default | Meaning |
|---|---|---|
| `PORT` / `HOST` | `4180` / `0.0.0.0` | Bind address |
| `INTERVAL` | `5000` | Poll interval (ms) |
| `FAIL_THRESHOLD` | `3` | Misses before **down** |
| `OK_THRESHOLD` | `2` | Replies before **recovered** |
| `LAT_THRESHOLD` / `LOSS_THRESHOLD` | `120` / `5` | **degraded** thresholds |
| `WEBHOOK_URL` | — | Alert webhook (or set in UI) |
| `DATA_DIR` | `data` | DB location |
| `DEMO_SEED` | — | Load demo fleet when set |

---

## 5. Reverse proxy + TLS (optional)

Front it with nginx/Caddy for HTTPS. The dashboard's WebSocket uses a
same-origin relative URL, so it follows whatever scheme/host the proxy serves
(`wss://` over TLS automatically). Minimal Caddy example:

```
monitor.example.com {
    reverse_proxy localhost:4180
}
```
