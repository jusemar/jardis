#!/usr/bin/env bash
# Inicia SÓ a aplicação web do Jardis em 127.0.0.1:5720 (use scripts/jardis-iniciar.sh para tudo).
#   scripts/web-iniciar.sh        → produção local (next build só se o código mudou + next start)
#   scripts/web-iniciar.sh dev    → desenvolvimento (next dev)
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/web-comum.sh"
cd "$JARDIS_DIR"

if jardis_web_rodando; then ok "Aplicação web já ativa (PID $(cat "$JARDIS_WEB_PID")): http://localhost:$JARDIS_WEB_PORTA"; exit 0; fi
if porta_ocupada "$JARDIS_WEB_PORTA"; then erro "Porta $JARDIS_WEB_PORTA ocupada por outro processo. Nada foi iniciado."; exit 1; fi

modo="${1:-producao}"
case "$modo" in
  producao)
    # Recompila só se algum arquivo do código for mais novo que o último build.
    if [[ ! -f .next/BUILD_ID ]] || [[ -n "$(find src next.config.ts package.json -newer .next/BUILD_ID -print -quit)" ]]; then
      echo "  … compilando (next build)"; scripts/build-isolado.sh admin >>"$JARDIS_WEB_LOG" 2>&1 || { erro "Build falhou (log: $JARDIS_WEB_LOG)"; exit 1; }
    fi
    comando=(env -u JARDIS_BUILD npm run start) ;;
  dev) comando=(npm run dev) ;;
  *) erro "Modo inválido: $modo (use producao ou dev)"; exit 1 ;;
esac

setsid "${comando[@]}" >>"$JARDIS_WEB_LOG" 2>&1 < /dev/null &
echo $! > "$JARDIS_WEB_PID"
for _ in $(seq 1 90); do
  curl -s -o /dev/null "http://127.0.0.1:$JARDIS_WEB_PORTA/" && { ok "Aplicação web ($modo) em http://localhost:$JARDIS_WEB_PORTA"; exit 0; }
  sleep 1
done
erro "A aplicação não respondeu em 90 s (log: $JARDIS_WEB_LOG)"; exit 1
