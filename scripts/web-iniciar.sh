#!/usr/bin/env bash
# Inicia a aplicação web do Jardis em 127.0.0.1:5720 (nunca fora do localhost).
#   scripts/web-iniciar.sh            → modo produção local (next build + next start)
#   scripts/web-iniciar.sh dev        → modo desenvolvimento (next dev)
#   scripts/web-iniciar.sh dev-admin  → desenvolvimento + pré-visualização local do painel
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/web-comum.sh"
cd "$JARDIS_WEB_DIR"

if jardis_web_rodando; then
  echo "Já está rodando (PID $(cat "$JARDIS_WEB_PID")): http://localhost:$JARDIS_WEB_PORTA"
  exit 0
fi
if ss -ltn | grep -q ":$JARDIS_WEB_PORTA "; then
  echo "A porta $JARDIS_WEB_PORTA está ocupada por outro processo. Nada foi iniciado." >&2
  exit 1
fi

modo="${1:-producao}"
case "$modo" in
  producao)  npm run build >>"$JARDIS_WEB_LOG" 2>&1; comando=(npm run start) ;;
  dev)       comando=(npm run dev) ;;
  dev-admin) export JARDIS_ADMIN_PREVIEW_LOCAL=1; comando=(npm run dev) ;;
  *) echo "Modo inválido: $modo (use producao, dev ou dev-admin)" >&2; exit 1 ;;
esac

# setsid cria um grupo de processos próprio, para o web-parar.sh encerrar só ele.
setsid "${comando[@]}" >>"$JARDIS_WEB_LOG" 2>&1 < /dev/null &
echo $! > "$JARDIS_WEB_PID"

for _ in $(seq 1 60); do
  if curl -s -o /dev/null "http://127.0.0.1:$JARDIS_WEB_PORTA/"; then
    echo "Jardis web ($modo) em http://localhost:$JARDIS_WEB_PORTA  ·  painel: http://localhost:$JARDIS_WEB_PORTA/admin"
    echo "Log: $JARDIS_WEB_LOG"
    exit 0
  fi
  sleep 1
done
echo "Não respondeu em 60 s. Veja o log: $JARDIS_WEB_LOG" >&2
exit 1
