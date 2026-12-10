#!/usr/bin/env bash
# Build ISOLADO por equipe, no mesmo checkout (contrato: docs/APLICACAO-WEB.md, "Isolamento de builds").
#   scripts/build-isolado.sh admin  → .next       + tsconfig.json       (Admin; servidor 5720; testes em 5721)
#   scripts/build-isolado.sh home   → .next-home  + tsconfig.home.json  (Home/Codex; testes em 5722)
# Um build por vez (flock): dois builds simultâneos disputariam next-env.d.ts e a CPU/RAM do WSL.
# next-env.d.ts é restaurado ao fim (o build da Home o reescreve apontando para .next-home).
set -euo pipefail
alvo="${1:-}"
case "$alvo" in admin|home) ;; *) echo "uso: $0 admin|home" >&2; exit 2 ;; esac
cd "$(dirname "${BASH_SOURCE[0]}")/.."

exec 9>.next-build.lock
if ! flock -w 1200 9; then echo "Outro build do Jardis está em andamento há mais de 20 min; nada foi feito." >&2; exit 1; fi

copia=""
if [[ -f next-env.d.ts ]]; then copia="$(mktemp)"; cp -p next-env.d.ts "$copia"; fi
restaurar() { if [[ -n "$copia" && -f "$copia" ]]; then cp -p "$copia" next-env.d.ts; rm -f "$copia"; fi; }
trap restaurar EXIT

if [[ "$alvo" == home ]]; then
  JARDIS_BUILD=home NEXT_TELEMETRY_DISABLED=1 npx next build
else
  env -u JARDIS_BUILD NEXT_TELEMETRY_DISABLED=1 npx next build
fi
