#!/usr/bin/env bash
# Encerra somente a aplicação web do Jardis iniciada por web-iniciar.sh.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/web-comum.sh"

if ! jardis_web_rodando; then
  echo "A aplicação web do Jardis não está rodando."
  rm -f "$JARDIS_WEB_PID"
  exit 0
fi
pid="$(cat "$JARDIS_WEB_PID")"
# Encerra o grupo de processos criado pelo setsid (npm + next).
kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid"
for _ in $(seq 1 15); do
  kill -0 "$pid" 2>/dev/null || break
  sleep 1
done
kill -0 "$pid" 2>/dev/null && kill -KILL -- "-$pid" 2>/dev/null || true
rm -f "$JARDIS_WEB_PID"
echo "Aplicação web do Jardis encerrada."
