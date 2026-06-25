#!/usr/bin/env bash
# Easy local test: build + run Squib on port 7777 with a demo fleet.
# Uses an isolated test DB (data-test/) so it won't touch your main instance.
#
#   ./run-local.sh                 # port 7777, demo fleet
#   PORT=8080 ./run-local.sh       # override the port
#   DEMO_SEED= ./run-local.sh      # start empty (no demo hosts)
set -euo pipefail
cd "$(dirname "$0")"

[ -d node_modules ] || npm install
npm run build

PORT="${PORT:-7777}"
echo
echo "  Squib test instance → http://localhost:${PORT}"
echo "  (Ctrl-C to stop)"
echo
exec env PORT="${PORT}" DEMO_SEED="${DEMO_SEED-1}" DATA_DIR="${DATA_DIR:-data-test}" \
  NODE_OPTIONS=--no-warnings node dist/server.js
