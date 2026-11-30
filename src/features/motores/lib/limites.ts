import "server-only";

import { ErroMotor } from "../types/motor";

// Limites de execução do Jardis (aplicados ANTES de chamar o motor).
export const LIMITES = {
  caracteresPorMensagem: 4000,
  mensagensDeHistorico: 20,
  caracteresDeHistorico: 12000,
  pedidosPorMinuto: 20,
  tempoMaximoMs: 120_000,
} as const;

type Estado = { emAndamento?: AbortController; janela: number[] };
const global = globalThis as unknown as {
  __jardisLimites?: Map<string, Estado>;
};
const estados = (global.__jardisLimites ??= new Map());

function estadoDe(usuarioId: string): Estado {
  let e = estados.get(usuarioId);
  if (!e) estados.set(usuarioId, (e = { janela: [] }));
  return e;
}

export class LimiteExcedidoErro extends Error {}

/**
 * Reserva a execução: um pedido por vez por usuário e no máximo N por minuto.
 * Devolve o AbortController (interrupção ou tempo-limite) e a função de liberação.
 */
export function reservarExecucao(usuarioId: string) {
  const e = estadoDe(usuarioId);
  const agora = Date.now();
  e.janela = e.janela.filter((t) => agora - t < 60_000);
  if (e.emAndamento)
    throw new LimiteExcedidoErro("Já existe uma resposta em andamento.");
  if (e.janela.length >= LIMITES.pedidosPorMinuto)
    throw new LimiteExcedidoErro("Limite de pedidos por minuto atingido.");
  e.janela.push(agora);
  const controle = new AbortController();
  const tempo = setTimeout(
    () => controle.abort(new ErroMotor("tempo_esgotado", "Tempo esgotado.")),
    LIMITES.tempoMaximoMs,
  );
  e.emAndamento = controle;
  return {
    sinal: controle.signal,
    liberar: () => {
      clearTimeout(tempo);
      if (e.emAndamento === controle) e.emAndamento = undefined;
    },
  };
}

/** Interrompe a resposta em andamento do usuário (se houver). */
export function interromperExecucao(usuarioId: string) {
  const e = estados.get(usuarioId);
  if (!e?.emAndamento) return false;
  e.emAndamento.abort(
    new ErroMotor("interrompido", "Interrompido pelo usuário."),
  );
  return true;
}
