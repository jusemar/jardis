#!/usr/bin/env bash
# INICIALIZAÇÃO CENTRALIZADA DO JARDIS (Etapa 10). Um comando sobe tudo o que a aplicação precisa:
#   PostgreSQL do Jardis → Ollama → executor OpenJarvis do Jardis → aplicação web (localhost:5720).
# Reaproveita o que já estiver ativo, não duplica processos e não toca em serviços de outros projetos.
#   scripts/jardis-iniciar.sh         # produção local (build quando o código mudou)
#   scripts/jardis-iniciar.sh dev     # aplicação em modo desenvolvimento
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/jardis-comum.sh"
cd "$JARDIS_DIR"
echo "Jardis — iniciando"

echo "1/5 Dependências"
falhou=0
for cmd in docker curl ss openssl; do command -v "$cmd" >/dev/null || { erro "comando ausente: $cmd"; falhou=1; }; done
[[ -x "$JARDIS_NODE_BIN/node" ]] || { erro "Node isolado ausente: $JARDIS_NODE_BIN"; falhou=1; }
[[ -x "$JARDIS_STACK/OpenJarvis/.venv/bin/jarvis" ]] || { erro "OpenJarvis ausente"; falhou=1; }
[[ -x "$JARDIS_STACK/ollama/bin/ollama" ]] || { erro "Ollama ausente"; falhou=1; }
docker info >/dev/null 2>&1 || { erro "Docker não está respondendo"; falhou=1; }
[[ -d node_modules ]] || { erro "Dependências npm ausentes (rode: npm install)"; falhou=1; }
(( falhou )) && exit 1
ok "dependências presentes"
[[ -f .env.local ]] || scripts/jardis-configurar-ambiente.sh

echo "2/5 Banco de dados"
scripts/jardis-banco.sh subir
npm run -s db:migrar >/dev/null && ok "migrations aplicadas"
npm run -s db:semear >/dev/null && ok "contextos de demonstração conferidos"

echo "3/5 Ollama"
if curl -fs -m 2 http://127.0.0.1:11434/api/version >/dev/null; then
  if [[ -f "$JARDIS_OLLAMA_MARCA" ]]; then ok "Ollama já ativo (iniciado antes pelo Jardis)"
  else ok "Ollama já ativo (de outro processo: reaproveitado e não será parado pelo Jardis)"; fi
else
  "$JARDIS_STACK/bin/ollama-start.sh" >/dev/null && touch "$JARDIS_OLLAMA_MARCA" && ok "Ollama iniciado"
fi
"$JARDIS_STACK/ollama/bin/ollama" list 2>/dev/null | grep -q '^qwen3.5:2b' || { erro "Modelo qwen3.5:2b ausente (não baixo modelos sem autorização)"; exit 1; }

echo "4/5 Motor de inteligência e voz"
scripts/jardis-executor.sh subir

echo "5/5 Aplicação web"
scripts/web-iniciar.sh "${1:-producao}"

# Aviso se ainda não há proprietário.
if ! docker exec -e PGPASSWORD="$(ler_env_local JARDIS_PG_SUPERUSUARIO_SENHA)" "$JARDIS_PG_CONTAINER" psql -U postgres -d jardis_desenvolvimento -tAc \
  "select 1 from perfis_plataforma where papel='proprietario' limit 1" 2>/dev/null | grep -q 1; then
  aviso "Nenhum proprietário configurado. Rode uma vez: npm run proprietario:configurar"
fi
echo
echo "Jardis pronto:  http://localhost:$JARDIS_WEB_PORTA/admin   (Home pública: http://localhost:$JARDIS_WEB_PORTA)"
echo "Para desligar:  scripts/jardis-parar.sh"
