#!/usr/bin/env bash
source "$(dirname "${BASH_SOURCE[0]}")/web-comum.sh"
if jardis_web_rodando; then ok "Aplicação web ativa (PID $(cat "$JARDIS_WEB_PID")) em http://localhost:$JARDIS_WEB_PORTA"; else aviso "Aplicação web parada"; fi
