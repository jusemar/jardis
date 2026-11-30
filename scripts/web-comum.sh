#!/usr/bin/env bash
# Compatibilidade: os scripts web-* usam a configuração comum do Jardis.
source "$(dirname "${BASH_SOURCE[0]}")/jardis-comum.sh"
jardis_web_rodando() { pid_vivo "$JARDIS_WEB_PID"; }
