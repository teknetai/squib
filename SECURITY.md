# Security Policy

## Supported versions

Teknet is pre-1.0; security fixes are applied to the latest `main`.

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

Instead, use GitHub's private vulnerability reporting:
**Security → Report a vulnerability** on the repository, or open a private
security advisory. Include steps to reproduce and the impact you observed. We
aim to acknowledge reports within a few days.

## Notes for operators

Teknet is an infrastructure tool — deploy it with that in mind:

- **It runs `ping` against the hosts you configure.** Only monitor systems you
  are authorized to probe.
- **The dashboard and API are unauthenticated** in this version. Do not expose
  port `4180` directly to the internet — put it behind a reverse proxy with
  authentication / network restrictions (see `DEPLOY.md`).
- **The alert `webhook_url` is a secret.** It is stored in the local SQLite DB
  (`DATA_DIR`). Protect that file and your backups accordingly.
- **ICMP from a container** requires `CAP_NET_RAW`; grant nothing broader.
