#!/usr/bin/env bash
# Mostra se a aplicação web do Jardis está rodando.
source "$(dirname "${BASH_SOURCE[0]}")/web-comum.sh"
if jardis_web_rodando; then
  echo "Rodando (PID $(cat "$JARDIS_WEB_PID")) em http://localhost:$JARDIS_WEB_PORTA"
  ss -ltn | grep ":$JARDIS_WEB_PORTA " || true
else
  echo "Parada."
fi
