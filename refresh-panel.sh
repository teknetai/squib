#!/usr/bin/env bash
# Refresh the Teknet control panel: pull live container + resource stats from a
# Docker host over SSH, regenerate control-panel.html, and open it.
#
#   ./refresh-panel.sh root@1.2.3.4         # any docker host you can SSH to
#   SQUIB_HOST=root@1.2.3.4 ./refresh-panel.sh
#
# Uses your normal SSH auth (key/agent, or it'll prompt for the password).
set -euo pipefail
cd "$(dirname "$0")"
HOST="${1:-${SQUIB_HOST:-root@your-docker-host}}"
DATA="$(mktemp)"
trap 'rm -f "$DATA"' EXIT

echo "Collecting docker + resource stats from $HOST ..."
ssh -o ConnectTimeout=20 "$HOST" '
echo "===HOSTINFO==="; hostname; ( . /etc/os-release; echo "$PRETTY_NAME" ); uname -r; uname -m; nproc; cat /proc/loadavg; uptime -p
echo "===FREE==="; free -m
echo "===DF==="; df -h /
echo "===DOCKERVER==="; docker --version
echo "===K8S==="; ( kubectl get nodes -o wide 2>/dev/null || k3s kubectl get nodes 2>/dev/null || echo "no kubernetes" )
echo "===DOCKERDF==="; docker system df
echo "===PS==="; docker ps -a --format "{{json .}}"
echo "===STATS==="; docker stats --no-stream --format "{{json .}}"
echo "===END==="
' > "$DATA"

node tools/panel-gen.mjs "$DATA" control-panel.html
echo "→ $(pwd)/control-panel.html"
open control-panel.html 2>/dev/null || true
