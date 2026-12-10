#!/usr/bin/env bash
# Servidor de TESTES de um build isolado, só em 127.0.0.1 e com o banco jardis_testes.
#   scripts/servir-isolado.sh admin  → .next       em 127.0.0.1:5721
#   scripts/servir-isolado.sh home   → .next-home  em 127.0.0.1:5722
# Roda em primeiro plano (quem iniciou encerra). Nunca usa o banco de desenvolvimento.
set -euo pipefail
alvo="${1:-}"
case "$alvo" in admin) porta=5721; dir=.next ;; home) porta=5722; dir=.next-home ;; *) echo "uso: $0 admin|home" >&2; exit 2 ;; esac
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[[ -f "$dir/BUILD_ID" ]] || { echo "Sem build em $dir (rode scripts/build-isolado.sh $alvo)." >&2; exit 1; }
set -a; source .env.local; set +a
[[ "${DATABASE_URL_TESTES:-}" == */jardis_testes* ]] || { echo "DATABASE_URL_TESTES precisa apontar para jardis_testes." >&2; exit 1; }
export DATABASE_URL="$DATABASE_URL_TESTES" BETTER_AUTH_URL="http://localhost:$porta" NEXT_TELEMETRY_DISABLED=1 HF_HUB_OFFLINE=1
if [[ "$alvo" == home ]]; then export JARDIS_BUILD=home; else unset JARDIS_BUILD; fi
exec npx next start --hostname 127.0.0.1 --port "$porta"
