#!/usr/bin/env bash
# Executor OpenJarvis do Jardis: subir | parar | estado.
# Reaproveita a instalação existente (~/jardes-stack/OpenJarvis/.venv) com uma HOME PRÓPRIA
# (padrão comprovado no ADR-001 e na Etapa 08). Não reinstala nem altera o OpenJarvis.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/jardis-comum.sh"
source "$JARDIS_STACK/bin/env.sh"                 # HF_HUB_OFFLINE=1, JARDIS_CUDA_LIBS, caminhos da stack
export OPENJARVIS_HOME="$JARDIS_EXEC_DIR/home" HF_HUB_OFFLINE=1
URL="http://127.0.0.1:$JARDIS_EXEC_PORTA"

saudavel() { curl -fs -m 3 "$URL/health" >/dev/null 2>&1; }

subir() {
  if saudavel; then ok "Executor OpenJarvis do Jardis já ativo ($URL)"; return; fi
  porta_ocupada "$JARDIS_EXEC_PORTA" && { erro "Porta $JARDIS_EXEC_PORTA ocupada por outro processo"; exit 1; }
  [[ -x "$JARDIS_STACK/OpenJarvis/.venv/bin/jarvis" ]] || { erro "OpenJarvis não encontrado em $JARDIS_STACK/OpenJarvis"; exit 1; }
  cd "$JARDIS_STACK/OpenJarvis"
  LD_LIBRARY_PATH="$JARDIS_CUDA_LIBS${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" \
    setsid nohup .venv/bin/jarvis serve --host 127.0.0.1 --port "$JARDIS_EXEC_PORTA" >>"$JARDIS_EXEC_LOG" 2>&1 < /dev/null &
  echo $! > "$JARDIS_EXEC_PID"
  for _ in $(seq 1 120); do saudavel && break; sleep 1; done
  saudavel || { erro "Executor não respondeu em 120 s (log: $JARDIS_EXEC_LOG)"; exit 1; }
  ok "Executor OpenJarvis do Jardis pronto ($URL)"
}

parar() {
  if pid_vivo "$JARDIS_EXEC_PID"; then
    local pid; pid=$(cat "$JARDIS_EXEC_PID")
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
    kill -0 "$pid" 2>/dev/null && kill -KILL -- "-$pid" 2>/dev/null || true
    ok "Executor OpenJarvis do Jardis parado"
  else ok "Executor OpenJarvis do Jardis já estava parado"; fi
  rm -f "$JARDIS_EXEC_PID"
}

estado() { if saudavel; then ok "Executor OpenJarvis: ativo ($URL)"; else aviso "Executor OpenJarvis: parado"; fi; }

case "${1:-estado}" in subir) subir ;; parar) parar ;; estado) estado ;; *) erro "uso: $0 subir|parar|estado"; exit 1 ;; esac
