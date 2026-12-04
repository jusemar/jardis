// Consumo de modelos (preparação): tokens e custo por tarefa, agente e empresa, limites diário e
// mensal, histórico consultável. Nesta etapa o registro é EM MEMÓRIA (só modelos locais, custo 0);
// a tabela no PostgreSQL entra junto com a primeira chamada paga autorizada (ver docs/ARQUITETURA.md §11).
import type { ProvedorIA, UsoTokens } from "../types/motor";
import type { TipoTarefa } from "./politica-ia";

export type EventoConsumo = {
  em: Date;
  provedor: ProvedorIA;
  modelo: string;
  tarefa: TipoTarefa;
  agente?: string;
  contextoId?: string;
  usuarioId?: string;
  uso: UsoTokens;
  custoUSD: number;
};

/** Preço por milhão de tokens (definido na autorização; nada é presumido aqui). */
export type PrecoModelo = {
  entradaPorMilhaoUSD: number;
  saidaPorMilhaoUSD: number;
};

export function custoEstimado(uso: UsoTokens, preco?: PrecoModelo): number {
  if (!preco) return 0;
  return (
    (uso.entrada * preco.entradaPorMilhaoUSD +
      uso.saida * preco.saidaPorMilhaoUSD) /
    1_000_000
  );
}

export interface RegistroConsumo {
  registrar(evento: EventoConsumo): Promise<void>;
  /** Gasto (USD) e tokens no período, com filtros opcionais. */
  totais(filtro: {
    desde: Date;
    provedor?: ProvedorIA;
    agente?: string;
    contextoId?: string;
  }): Promise<{
    custoUSD: number;
    entrada: number;
    saida: number;
    eventos: number;
  }>;
}

export class RegistroConsumoMemoria implements RegistroConsumo {
  private eventos: EventoConsumo[] = [];

  async registrar(evento: EventoConsumo) {
    this.eventos.push(evento);
  }

  async totais(filtro: Parameters<RegistroConsumo["totais"]>[0]) {
    const lista = this.eventos.filter(
      (e) =>
        e.em >= filtro.desde &&
        (!filtro.provedor || e.provedor === filtro.provedor) &&
        (!filtro.agente || e.agente === filtro.agente) &&
        (!filtro.contextoId || e.contextoId === filtro.contextoId),
    );
    return {
      custoUSD: lista.reduce((s, e) => s + e.custoUSD, 0),
      entrada: lista.reduce((s, e) => s + e.uso.entrada, 0),
      saida: lista.reduce((s, e) => s + e.uso.saida, 0),
      eventos: lista.length,
    };
  }
}

/** Início do dia e do mês (fuso do proprietário) para os limites. */
export function inicioDoPeriodo(agora: Date, periodo: "dia" | "mes"): Date {
  const local = new Date(
    agora.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }),
  );
  const desvio = agora.getTime() - local.getTime();
  local.setHours(0, 0, 0, 0);
  if (periodo === "mes") local.setDate(1);
  return new Date(local.getTime() + desvio);
}
