#!/usr/bin/env bash
# PostgreSQL exclusivo do Jardis em Docker: subir | parar | estado | bootstrap.
# Só toca no container/volume "jardis-postgres-local*". Nunca em containers de outros projetos.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/jardis-comum.sh"

existe()  { docker container inspect "$JARDIS_PG_CONTAINER" >/dev/null 2>&1; }
rodando() { [[ "$(docker container inspect -f '{{.State.Running}}' "$JARDIS_PG_CONTAINER" 2>/dev/null)" == true ]]; }
pronto()  { docker exec "$JARDIS_PG_CONTAINER" pg_isready -U postgres -q 2>/dev/null; }

subir() {
  command -v docker >/dev/null || { erro "Docker não encontrado"; exit 1; }
  [[ -f "$JARDIS_DIR/.env.local" ]] || "$JARDIS_DIR/scripts/jardis-configurar-ambiente.sh"
  if rodando; then ok "PostgreSQL do Jardis já está ativo (127.0.0.1:$JARDIS_PG_PORTA)"
  elif existe; then docker start "$JARDIS_PG_CONTAINER" >/dev/null; ok "PostgreSQL do Jardis iniciado"
  else
    docker image inspect "$JARDIS_PG_IMAGEM" >/dev/null 2>&1 || { erro "Imagem $JARDIS_PG_IMAGEM ausente (não baixo nada sem autorização)"; exit 1; }
    porta_ocupada "$JARDIS_PG_PORTA" && { erro "Porta $JARDIS_PG_PORTA ocupada"; exit 1; }
    docker run -d --name "$JARDIS_PG_CONTAINER" \
      --label projeto=jardis \
      -e POSTGRES_PASSWORD="$(ler_env_local JARDIS_PG_SUPERUSUARIO_SENHA)" \
      -v "$JARDIS_PG_VOLUME:/var/lib/postgresql/data" \
      -p "127.0.0.1:$JARDIS_PG_PORTA:5432" \
      --restart no "$JARDIS_PG_IMAGEM" >/dev/null
    ok "Container $JARDIS_PG_CONTAINER criado (volume $JARDIS_PG_VOLUME, 127.0.0.1:$JARDIS_PG_PORTA)"
  fi
  for _ in $(seq 1 60); do pronto && break; sleep 1; done
  pronto || { erro "PostgreSQL não ficou pronto"; exit 1; }
  bootstrap
}

# Cria papéis e bancos de forma idempotente (as senhas vêm do .env.local, via variáveis psql).
bootstrap() {
  docker exec -i -e PGPASSWORD="$(ler_env_local JARDIS_PG_SUPERUSUARIO_SENHA)" "$JARDIS_PG_CONTAINER" \
    psql -U postgres -q -v ON_ERROR_STOP=1 \
    -v senha_migracao="$(ler_env_local JARDIS_PG_MIGRACAO_SENHA)" \
    -v senha_app="$(ler_env_local JARDIS_PG_APP_SENHA)" <<'SQL' >/dev/null
SELECT format('CREATE ROLE jardis_migracao LOGIN PASSWORD %L', :'senha_migracao')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jardis_migracao') \gexec
SELECT format('CREATE ROLE jardis_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', :'senha_app')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jardis_app') \gexec
ALTER ROLE jardis_app NOBYPASSRLS NOSUPERUSER;
SELECT 'CREATE DATABASE jardis_desenvolvimento OWNER jardis_migracao'
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'jardis_desenvolvimento') \gexec
SELECT 'CREATE DATABASE jardis_testes OWNER jardis_migracao'
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'jardis_testes') \gexec
REVOKE ALL ON DATABASE jardis_desenvolvimento FROM PUBLIC;
REVOKE ALL ON DATABASE jardis_testes FROM PUBLIC;
GRANT CONNECT ON DATABASE jardis_desenvolvimento TO jardis_app;
GRANT CONNECT ON DATABASE jardis_testes TO jardis_app;
-- Etapa 11: pgvector (não é extensão "confiável": só o superusuário cria).
\c jardis_desenvolvimento
CREATE EXTENSION IF NOT EXISTS vector;
\c jardis_testes
CREATE EXTENSION IF NOT EXISTS vector;
SQL
  ok "Papéis jardis_migracao/jardis_app e bancos jardis_desenvolvimento/jardis_testes conferidos"
}

parar() { if rodando; then docker stop "$JARDIS_PG_CONTAINER" >/dev/null; ok "PostgreSQL do Jardis parado (dados preservados no volume)"; else ok "PostgreSQL do Jardis já estava parado"; fi; }
estado() { if rodando && pronto; then ok "PostgreSQL do Jardis: ativo (127.0.0.1:$JARDIS_PG_PORTA)"; else aviso "PostgreSQL do Jardis: parado"; fi; }

case "${1:-estado}" in subir) subir ;; parar) parar ;; estado) estado ;; bootstrap) bootstrap ;; *) erro "uso: $0 subir|parar|estado"; exit 1 ;; esac
