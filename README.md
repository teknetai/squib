<div align="center">

# Squib

**Network monitoring that's actually nice to look at.** *Provided by Teknet.*
ICMP up/down, latency and packet-loss tracking with a live, modern dashboard —
real poller, real time-series, real webhook alerting. No agents, no mock data.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.5-43853d.svg)](https://nodejs.org)
![Built with TypeScript](https://img.shields.io/badge/built%20with-TypeScript-3178c6.svg)
[![CI](https://github.com/teknetai/squib/actions/workflows/ci.yml/badge.svg)](https://github.com/teknetai/squib/actions)

![Squib overview](docs/overview.png)

</div>

## Why

Most network monitoring is either powerful but painful (Zabbix, Nagios) or
polished but heavy and pricey. Squib aims for the gap: stand it up in a couple of
minutes, point it at your hosts, and get a dashboard you'd happily put on a NOC
wall — with alerting you can actually trust.

- **Real ICMP monitoring** — up/down, latency, packet loss, per-host history.
- **Trustworthy alerting** — flap detection means a single blip never pages you;
  a host only goes *down* after N consecutive misses, *recovers* after M replies.
- **Subnet discovery** — scan a CIDR or range (nmap if present, else a built-in
  ICMP sweep), review the alive hosts, bulk-add them.
- **Add / edit / remove** hosts inline from the detail drawer.
- **Live dashboard** — streams over WebSocket. Overview, sortable host table,
  per-host detail with RTT charts, incidents, light/dark.
- **One webhook channel** — Slack / Teams / Discord / PagerDuty-compatible.
- **Optional access gate** — a stealth login page guards the whole app behind a
  password when `GATE_PASSWORD` is set.
- **Zero heavy deps** — Node + built-in SQLite + the system `ping`. No agents, no
  database server.

## Quick start

```bash
npm install
DEMO_SEED=1 npm run dev      # http://localhost:4180
```

`DEMO_SEED=1` loads a demo fleet of well-known public IPs (8.8.8.8, 1.1.1.1,
4.2.2.2, …) plus a couple of deliberately unreachable addresses, so you can watch
a host go down, an incident open, and the recovery flow with real latency.
Without it, the fleet starts empty — add hosts via the UI, the API, or discovery.

### Docker

```bash
docker compose up -d --build      # http://localhost:4180
```

ICMP from inside the container needs `CAP_NET_RAW` (already set in
`docker-compose.yml`). Full production / VM instructions are in **[DEPLOY.md](DEPLOY.md)**.

![Squib hosts](docs/hosts.png)

## Access gate

Set `GATE_PASSWORD` and the app is guarded by a stealth login page — the
dashboard, every `/api/*` route, and the WebSocket all require a valid session
cookie. Leave it unset for open local dev.

```bash
GATE_PASSWORD='your-key' npm start      # or -e GATE_PASSWORD=... with Docker
```

![Squib access gate](docs/gate.png)

## How it works

```
 system `ping` ──▶ poller (flap-detecting state machine) ──▶ SQLite (time-series)
                          │                                       │
                     webhook alerts                  REST API + WebSocket ──▶ dashboard
```

| File | Responsibility |
|---|---|
| `src/pinger.ts` | Wraps the OS `ping` (no root, cross-platform). Probe count/timeout are env-tunable. |
| `src/poller.ts` | Polls all hosts each interval, stores a sample, runs the state machine, opens/resolves incidents, fires webhooks. |
| `src/discovery.ts` | Subnet scan: CIDR/range → nmap or ICMP sweep → reverse DNS → bulk add. |
| `src/db.ts` | Storage via Node's built-in `node:sqlite`. Swap for Postgres/Timescale at scale. |
| `src/alerts.ts` | Webhook delivery (UI- or `WEBHOOK_URL`-configured). |
| `src/server.ts` | REST API + static UI + WebSocket + the access gate, on one port. |
| `public/index.html` | The single-file dashboard. |
| `public/gate.html` | The stealth access-gate page. |

## Configuration

All via environment variables (see [`.env.example`](.env.example)):

| Var | Default | Meaning |
|---|---|---|
| `PORT` / `HOST` | `4180` / `0.0.0.0` | Bind address |
| `INTERVAL` | `5000` | Poll interval (ms) |
| `PING_COUNT` | `3` | Packets per probe |
| `PING_TIMEOUT` | `4` | Seconds to wait per probe |
| `FAIL_THRESHOLD` | `3` | Misses before **down** |
| `OK_THRESHOLD` | `2` | Replies before **recovered** |
| `LAT_THRESHOLD` / `LOSS_THRESHOLD` | `120` / `5` | **degraded** thresholds |
| `WEBHOOK_URL` | — | Alert webhook (or set in the UI) |
| `GATE_PASSWORD` | — | When set, the access gate guards the app |
| `DATA_DIR` | `data` | Where `squib.db` lives |
| `DEMO_SEED` | — | Load the demo fleet when set |

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/hosts` | Fleet summary (status, latency, history) |
| `GET` | `/api/host/:id` | One host + state-change timeline |
| `POST` | `/api/hosts` | Add a host |
| `PATCH` | `/api/host/:id` | Edit a host |
| `DELETE` | `/api/host/:id` | Remove a host |
| `POST` | `/api/hosts/import` | CSV import |
| `POST` | `/api/hosts/bulk` | Bulk add (used by discovery) |
| `POST` | `/api/discover` · `GET /api/discover/suggest` | Subnet scan + suggested range |
| `GET` | `/api/incidents` | Active + resolved incidents |
| `GET`/`POST` | `/api/settings` | Get/set the alert `webhook_url` |
| `POST` | `/api/login` · `/api/logout` | Access gate |

## Roadmap

- [x] Subnet discovery
- [x] Add / edit / remove hosts
- [x] Access gate
- [ ] SNMP polling (CPU / memory / interfaces)
- [ ] Remote probe agent (monitor internal networks from a central instance)
- [ ] More alert channels + escalation / on-call
- [ ] Maintenance windows + alert dedup
- [ ] Vendor import adapters (Zabbix / PRTG / Prometheus)

## Contributing

PRs and issues welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). For vulnerabilities, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Teknet
