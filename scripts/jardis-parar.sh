#!/usr/bin/env bash
# Desliga com segurança SOMENTE o que pertence ao Jardis:
# aplicação web, executor OpenJarvis do Jardis, Ollama (só se o Jardis o iniciou) e o PostgreSQL do Jardis.
#   scripts/jardis-parar.sh            # desliga tudo do Jardis
#   scripts/jardis-parar.sh --manter-banco
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/jardis-comum.sh"
cd "$JARDIS_DIR"
echo "Jardis — desligando"
scripts/web-parar.sh
scripts/jardis-executor.sh parar
if [[ -f "$JARDIS_OLLAMA_MARCA" ]]; then
  # O Ollama é compartilhado: só para se o Jardis o iniciou e se o OpenJarvis principal não está ativo.
  if curl -fs -m 2 http://127.0.0.1:8710/health >/dev/null 2>&1; then
    aviso "Ollama mantido: a stack principal do OpenJarvis (:8710) está usando"
  else
    "$JARDIS_STACK/bin/ollama-stop.sh" >/dev/null 2>&1 || true
    ok "Ollama parado (tinha sido iniciado pelo Jardis)"
  fi
  rm -f "$JARDIS_OLLAMA_MARCA"
else
  ok "Ollama não foi iniciado pelo Jardis (mantido)"
fi
[[ "${1:-}" == "--manter-banco" ]] && ok "PostgreSQL do Jardis mantido" || scripts/jardis-banco.sh parar
echo "Pronto. Serviços de outros projetos não foram tocados."
