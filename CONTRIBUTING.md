# Contributing to Squib

Thanks for your interest! Squib is small and approachable on purpose — a poller,
a SQLite store, and a single-file dashboard. Contributions of all sizes welcome.

## Development setup

Requires **Node 22.5+** (Squib uses the built-in `node:sqlite`) and the system
`ping` binary (preinstalled on macOS/Linux).

```bash
git clone https://github.com/teknetai/squib.git
cd squib
npm install
DEMO_SEED=1 npm run dev      # live-reload dev server at http://localhost:4180
```

## Scripts

| Command | What |
|---|---|
| `npm run dev` | Dev server with live reload (tsx) |
| `npm run build` | Typecheck + compile `src/` → `dist/` |
| `npm start` | Run the compiled server |

Before opening a PR, make sure `npm run build` passes — it's also the typecheck.

## Where things live

- **Backend:** `src/` — `pinger` (ICMP), `poller` (state machine), `discovery`
  (subnet scan), `db`, `alerts`, `server` (REST + WebSocket + gate), `seed`.
- **Frontend:** `public/index.html` (dashboard) and `public/gate.html` (access
  gate) — self-contained, no build step. Keep them dependency-free.
- **Deploy:** `Dockerfile`, `docker-compose.yml`, `deploy/`, `DEPLOY.md`.

## Pull requests

1. Fork and branch off `main` (`feat/...`, `fix/...`).
2. Keep changes focused; one logical change per PR.
3. Match the surrounding style (no formatter enforced; just be consistent).
4. Update the README / `.env.example` if you add config or endpoints.
5. Describe what and why. Screenshots help for UI changes.

## Good first issues

- New import adapters (Zabbix/PRTG/Prometheus) behind the existing importer.
- Additional alert channels in `src/alerts.ts`.
- SNMP polling alongside ICMP in the poller.

## Security

For anything security-related, see [SECURITY.md](SECURITY.md) — please don't open
a public issue for vulnerabilities.
