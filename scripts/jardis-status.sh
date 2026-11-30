#!/usr/bin/env bash
# Estado de todos os serviços do Jardis.
source "$(dirname "${BASH_SOURCE[0]}")/jardis-comum.sh"
cd "$JARDIS_DIR"
echo "Jardis — estado"
scripts/jardis-banco.sh estado
if curl -fs -m 2 http://127.0.0.1:11434/api/version >/dev/null; then ok "Ollama: ativo$([[ -f $JARDIS_OLLAMA_MARCA ]] && echo ' (iniciado pelo Jardis)')"; else aviso "Ollama: parado"; fi
scripts/jardis-executor.sh estado
if curl -fs -m 2 "http://127.0.0.1:$JARDIS_EXEC_PORTA/v1/speech/health" | grep -q '"available":true'; then ok "Voz (Whisper + Kokoro): disponível"; else aviso "Voz: indisponível"; fi
if curl -s -o /dev/null -m 3 "http://127.0.0.1:$JARDIS_WEB_PORTA/"; then ok "Aplicação web: http://localhost:$JARDIS_WEB_PORTA/admin"; else aviso "Aplicação web: parada"; fi
