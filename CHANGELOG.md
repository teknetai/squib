# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/), and this project adheres to
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-06-25

Initial public release.

### Added
- ICMP poller wrapping the system `ping` (latency, packet loss, up/down) with
  env-tunable probe count/timeout and poll interval.
- Flap-detecting state machine (`FAIL_THRESHOLD` / `OK_THRESHOLD`) with degraded
  thresholds for latency and loss.
- Time-series storage via Node's built-in `node:sqlite`, with sample pruning.
- Incident open/resolve and one webhook alert channel
  (Slack/Teams/Discord/PagerDuty-compatible), via UI or `WEBHOOK_URL`.
- **Subnet discovery** — scan a CIDR/range (nmap or built-in ICMP sweep), resolve
  names, review, and bulk-add alive hosts.
- **Add / edit / remove** hosts from the detail drawer.
- **Access gate** — optional stealth login page guarding the dashboard, API, and
  WebSocket behind `GATE_PASSWORD`.
- REST API + static UI + WebSocket live stream on a single port.
- Single-file dashboard: overview, sortable host table, per-host detail with RTT
  charts, incidents, light/dark, CSV import.
- Containerized deployment (`Dockerfile`, `docker-compose.yml`) and bare-metal
  systemd unit; full guide in `DEPLOY.md`.
- Optional demo fleet of well-known public IPs behind `DEMO_SEED`.

[Unreleased]: https://github.com/teknetai/squib/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/teknetai/squib/releases/tag/v0.1.0
