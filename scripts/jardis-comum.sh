#!/usr/bin/env bash
# Configuração comum da inicialização centralizada do Jardis (Etapa 10).
# Nada aqui altera outros projetos: nomes, portas e volumes são exclusivos do Jardis.
JARDIS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
JARDIS_STACK="$HOME/jardes-stack"                       # nome antigo mantido de propósito (AGENTS.md §1)
JARDIS_NODE_BIN="$JARDIS_STACK/toolchains/nvm/versions/node/v22.23.5/bin"
JARDIS_RUN="$JARDIS_STACK/run"
JARDIS_LOGS="$JARDIS_STACK/logs"

# Aplicação web
JARDIS_WEB_PORTA=5720
JARDIS_WEB_PID="$JARDIS_RUN/jardis-web.pid"
JARDIS_WEB_LOG="$JARDIS_LOGS/jardis-web.log"

# PostgreSQL exclusivo do Jardis (mesma imagem usada pela Nooo, já presente localmente)
JARDIS_PG_CONTAINER=jardis-postgres-local
JARDIS_PG_VOLUME=jardis-postgres-local-dados
JARDIS_PG_IMAGEM=pgvector/pgvector:pg17
JARDIS_PG_PORTA=55434

# Executor OpenJarvis do Jardis (home própria, sem ferramentas, sem memória)
JARDIS_EXEC_DIR="$JARDIS_STACK/jardis-executor"
JARDIS_EXEC_PORTA=8740
JARDIS_EXEC_PID="$JARDIS_RUN/jardis-executor.pid"
JARDIS_EXEC_LOG="$JARDIS_LOGS/jardis-executor.log"

# Ollama (compartilhado; só é parado se o Jardis o iniciou)
JARDIS_OLLAMA_MARCA="$JARDIS_RUN/jardis-iniciou-ollama"

export PATH="$JARDIS_NODE_BIN:$PATH"
export NEXT_TELEMETRY_DISABLED=1
mkdir -p "$JARDIS_RUN" "$JARDIS_LOGS"

ok()    { printf '  \033[32m✔\033[0m %s\n' "$*"; }
aviso() { printf '  \033[33m!\033[0m %s\n' "$*"; }
erro()  { printf '  \033[31m✘\033[0m %s\n' "$*" >&2; }

pid_vivo() { [[ -f "$1" ]] && kill -0 "$(cat "$1")" 2>/dev/null; }
porta_ocupada() { ss -ltn | grep -q "127.0.0.1:$1 \|0.0.0.0:$1 \|\*:$1 \|\[::\]:$1 "; }

# Lê uma variável do .env.local sem executar o arquivo.
ler_env_local() { grep -E "^$1=" "$JARDIS_DIR/.env.local" 2>/dev/null | head -1 | cut -d= -f2-; }
