#!/usr/bin/env bash
# Configuração comum dos scripts da aplicação web do Jardis.
# Usa o Node isolado do Jardis (não toca no nvm padrão de ~/.nvm).
JARDIS_WEB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
JARDIS_NODE_BIN="$HOME/jardes-stack/toolchains/nvm/versions/node/v22.23.5/bin"
JARDIS_WEB_PORTA=5720
JARDIS_WEB_PID="$HOME/jardes-stack/run/jardis-web.pid"
JARDIS_WEB_LOG="$HOME/jardes-stack/logs/jardis-web.log"
export PATH="$JARDIS_NODE_BIN:$PATH"
export NEXT_TELEMETRY_DISABLED=1
mkdir -p "$(dirname "$JARDIS_WEB_PID")" "$(dirname "$JARDIS_WEB_LOG")"

jardis_web_rodando() {
  [[ -f "$JARDIS_WEB_PID" ]] && kill -0 "$(cat "$JARDIS_WEB_PID")" 2>/dev/null
}
