import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq, inArray, sql } from "drizzle-orm";

import type { TransacaoJardis } from "@/db/connection";
import { contextos, tarefaEventos, tarefas } from "@/db/schema";

import { canonico } from "./aprovacoes";

// Tarefas persistentes (Etapa 12.1). Sempre dentro do escopo RLS de quem pediu: o solicitante só vê e
// altera as próprias tarefas, nos contextos que pode ver.

export type EstadoTarefa = (typeof tarefas.$inferSelect)["estado"];
export const ESTADOS_ATIVOS: EstadoTarefa[] = [
  "pendente",
  "planejamento",
  "execucao",
  "aguardando_autorizacao",
];
export const ESTADOS_FINAIS: EstadoTarefa[] = [
  "concluida",
  "falhou",
  "cancelada",
];

/** Origem conversacional da tarefa (para devolver o resultado na mesma conversa). */
export type OrigemTarefa = {
  conversaId: string;
  conversaContextoId: string | null;
} | null;

/** Chave de duplicidade: mesmo agente + mesma entrada normalizada (minúsculas, sem acento, espaços). */
export function chaveDuplicidade(agente: string, entrada: unknown): string {
  const normal = (v: unknown): unknown =>
    typeof v === "string"
      ? v
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/\s+/g, " ")
          .trim()
      : Array.isArray(v)
        ? v.map(normal)
        : v && typeof v === "object"
          ? Object.fromEntries(
              Object.entries(v).map(([k, x]) => [k, normal(x)]),
            )
          : v;
  return createHash("sha256")
    .update(`${agente}|${canonico(normal(entrada))}`)
    .digest("hex")
    .slice(0, 40);
}

export async function registrarEvento(
  tx: TransacaoJardis,
  t: { id: string; contextoId: string },
  tipo: string,
  descricao: string,
  dados: object = {},
) {
  await tx.insert(tarefaEventos).values({
    tarefaId: t.id,
    contextoId: t.contextoId,
    tipo,
    descricao,
    dados,
  });
}

/**
 * Cria uma tarefa pendente. Se a MESMA atividade já estiver ativa no contexto, devolve a existente
 * (sem criar outra): `duplicada = true`.
 */
export async function criarTarefa(
  tx: TransacaoJardis,
  p: {
    contextoId: string;
    solicitanteId: string;
    agente: string;
    objetivo: string;
    entrada: unknown;
    etapasPrevistas: number;
    origem?: OrigemTarefa;
    tarefaPaiId?: string | null;
  },
): Promise<{ tarefa: typeof tarefas.$inferSelect; duplicada: boolean }> {
  const chave = chaveDuplicidade(p.agente, p.entrada);
  const [existente] = await tx
    .select()
    .from(tarefas)
    .where(
      and(
        eq(tarefas.contextoId, p.contextoId),
        eq(tarefas.chaveDuplicidade, chave),
        inArray(tarefas.estado, ESTADOS_ATIVOS),
      ),
    )
    .limit(1);
  if (existente) return { tarefa: existente, duplicada: true };
  try {
    const [nova] = await tx.transaction(async (sp) =>
      sp
        .insert(tarefas)
        .values({
          contextoId: p.contextoId,
          solicitanteId: p.solicitanteId,
          agente: p.agente,
          objetivo: p.objetivo,
          parametros: { entrada: p.entrada, origem: p.origem ?? null },
          chaveDuplicidade: chave,
          etapasPrevistas: p.etapasPrevistas,
          conversaId: p.origem?.conversaId ?? null,
          tarefaPaiId: p.tarefaPaiId ?? null,
        })
        .returning(),
    );
    await registrarEvento(
      tx,
      nova!,
      "criada",
      `Tarefa criada para o agente ${p.agente}.`,
    );
    return { tarefa: nova!, duplicada: false };
  } catch (erro) {
    // Corrida com outra criação idêntica (índice único parcial): devolve a que ganhou.
    if (
      (erro as { cause?: { code?: string }; code?: string }).cause?.code ===
        "23505" ||
      (erro as { code?: string }).code === "23505"
    ) {
      const [ganhou] = await tx
        .select()
        .from(tarefas)
        .where(
          and(
            eq(tarefas.contextoId, p.contextoId),
            eq(tarefas.chaveDuplicidade, chave),
            inArray(tarefas.estado, ESTADOS_ATIVOS),
          ),
        )
        .limit(1);
      if (ganhou) return { tarefa: ganhou, duplicada: true };
    }
    throw erro;
  }
}

/**
 * Cancelamento pelo solicitante: pendente → cancelada na hora; em andamento → pedido registrado e o
 * executor interrompe na próxima verificação (nunca vira "concluída"). Tarefa final: nada muda.
 */
export async function solicitarCancelamento(tx: TransacaoJardis, id: string) {
  const [t] = await tx
    .select()
    .from(tarefas)
    .where(eq(tarefas.id, id))
    .limit(1);
  if (!t) return { ok: false as const, motivo: "nao_encontrada" as const };
  if (ESTADOS_FINAIS.includes(t.estado))
    return {
      ok: false as const,
      motivo: "ja_finalizada" as const,
      estado: t.estado,
    };
  if (t.estado === "pendente" || t.estado === "aguardando_autorizacao") {
    await tx
      .update(tarefas)
      .set({
        estado: "cancelada",
        cancelamentoSolicitado: true,
        concluidaEm: new Date(),
      })
      .where(eq(tarefas.id, id));
    await registrarEvento(
      tx,
      t,
      "cancelada",
      "Cancelada pelo solicitante antes da execução.",
    );
    return { ok: true as const, estado: "cancelada" as const };
  }
  await tx
    .update(tarefas)
    .set({ cancelamentoSolicitado: true })
    .where(eq(tarefas.id, id));
  await registrarEvento(
    tx,
    t,
    "cancelamento_solicitado",
    "Cancelamento solicitado; a execução será interrompida na próxima etapa.",
  );
  return { ok: true as const, estado: "cancelamento_solicitado" as const };
}

export type TarefaResumo = {
  id: string;
  objetivo: string;
  agente: string;
  estado: EstadoTarefa;
  contexto: string;
  etapasPrevistas: number;
  etapasConcluidas: number;
  etapaAtual: string | null;
  erro: string | null;
  modelo: string | null;
  criadaEm: string;
  iniciadaEm: string | null;
  concluidaEm: string | null;
  tarefaPaiId: string | null;
  cancelamentoSolicitado: boolean;
};

function resumir(
  t: typeof tarefas.$inferSelect,
  contexto: string,
): TarefaResumo {
  return {
    id: t.id,
    objetivo: t.objetivo,
    agente: t.agente,
    estado: t.estado,
    contexto,
    etapasPrevistas: t.etapasPrevistas,
    etapasConcluidas: t.etapasConcluidas,
    etapaAtual: t.etapaAtual,
    erro: t.erro,
    modelo: t.modelo,
    criadaEm: t.criadaEm.toISOString(),
    iniciadaEm: t.iniciadaEm?.toISOString() ?? null,
    concluidaEm: t.concluidaEm?.toISOString() ?? null,
    tarefaPaiId: t.tarefaPaiId,
    cancelamentoSolicitado: t.cancelamentoSolicitado,
  };
}

export async function listarTarefas(tx: TransacaoJardis, limite = 50) {
  const linhas = await tx
    .select({ t: tarefas, contexto: contextos.nome })
    .from(tarefas)
    .innerJoin(contextos, eq(contextos.id, tarefas.contextoId))
    .orderBy(desc(tarefas.criadaEm))
    .limit(limite);
  return linhas.map((l) => resumir(l.t, l.contexto));
}

export async function obterTarefa(tx: TransacaoJardis, id: string) {
  const [l] = await tx
    .select({ t: tarefas, contexto: contextos.nome })
    .from(tarefas)
    .innerJoin(contextos, eq(contextos.id, tarefas.contextoId))
    .where(eq(tarefas.id, id))
    .limit(1);
  if (!l) return null;
  const eventos = await tx
    .select()
    .from(tarefaEventos)
    .where(eq(tarefaEventos.tarefaId, id))
    .orderBy(tarefaEventos.ocorridoEm, sql`id`);
  const filhas = await tx
    .select({ id: tarefas.id, agente: tarefas.agente, estado: tarefas.estado })
    .from(tarefas)
    .where(eq(tarefas.tarefaPaiId, id));
  return {
    ...resumir(l.t, l.contexto),
    entrada: (l.t.parametros as { entrada?: unknown }).entrada ?? null,
    resultado: l.t.resultado,
    eventos: eventos.map((e) => ({
      tipo: e.tipo,
      descricao: e.descricao,
      dados: e.dados,
      em: e.ocorridoEm.toISOString(),
    })),
    filhas,
  };
}
export type TarefaDetalhe = NonNullable<
  Awaited<ReturnType<typeof obterTarefa>>
>;
