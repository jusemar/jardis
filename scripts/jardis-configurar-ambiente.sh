#!/usr/bin/env bash
# Gera o .env.local do Jardis com credenciais ALEATÓRIAS (somente se ainda não existir).
# O arquivo fica com permissão 600 e é ignorado pelo Git. Nenhuma senha é fixa no código.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/jardis-comum.sh"
ARQ="$JARDIS_DIR/.env.local"
aleatorio() { openssl rand -hex "$1"; }
# Chave do cofre de credenciais de provedores (AES-256-GCM, só no servidor). Acrescentada também a um
# .env.local existente, sem ler nem alterar as outras credenciais.
garantir_chave_cofre() {
  if ! grep -q '^JARDIS_COFRE_CHAVE=' "$ARQ"; then
    printf '# Cofre das credenciais de provedores (SerpApi, OpenAI…): nunca versionar nem copiar\nJARDIS_COFRE_CHAVE=%s\n' "$(aleatorio 32)" >> "$ARQ"
    ok "Chave do cofre de credenciais criada no .env.local"
  fi
}
if [[ -f "$ARQ" ]]; then ok ".env.local já existe (mantido)"; garantir_chave_cofre; exit 0; fi
SUPER=$(aleatorio 24); MIGRACAO=$(aleatorio 24); APP=$(aleatorio 24)
umask 177
cat > "$ARQ" <<CONF
# Gerado por scripts/jardis-configurar-ambiente.sh em $(date -Iseconds). NÃO versionar.
# Superusuário do container local (usado só pelo bootstrap do banco)
JARDIS_PG_SUPERUSUARIO_SENHA=$SUPER
# Dono das tabelas: aplica migrations
JARDIS_PG_MIGRACAO_SENHA=$MIGRACAO
DATABASE_URL_MIGRACOES=postgres://jardis_migracao:$MIGRACAO@127.0.0.1:$JARDIS_PG_PORTA/jardis_desenvolvimento
# Papel da aplicação: sem superusuário e SEM BYPASSRLS (as políticas de RLS valem para ele)
JARDIS_PG_APP_SENHA=$APP
DATABASE_URL=postgres://jardis_app:$APP@127.0.0.1:$JARDIS_PG_PORTA/jardis_desenvolvimento
DATABASE_URL_TESTES=postgres://jardis_app:$APP@127.0.0.1:$JARDIS_PG_PORTA/jardis_testes
DATABASE_URL_MIGRACOES_TESTES=postgres://jardis_migracao:$MIGRACAO@127.0.0.1:$JARDIS_PG_PORTA/jardis_testes
# Better Auth
BETTER_AUTH_SECRET=$(aleatorio 32)
BETTER_AUTH_URL=http://localhost:$JARDIS_WEB_PORTA
# Motor de inteligência (executor OpenJarvis do Jardis) e voz
JARDIS_MOTOR_OPENJARVIS_URL=http://127.0.0.1:$JARDIS_EXEC_PORTA
JARDIS_VOZ_URL=http://127.0.0.1:$JARDIS_EXEC_PORTA
CONF
chmod 600 "$ARQ"
garantir_chave_cofre
ok ".env.local criado com credenciais aleatórias (permissão 600)"
