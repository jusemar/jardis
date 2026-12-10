import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import {
  type BancoJardis,
  comEscopo,
  type TransacaoJardis,
} from "@/db/connection";
import { experienciasAgentes } from "@/db/schema";

import {
  type EfeitoExperiencia,
  type ExperienciaAprovada,
  type TipoExperiencia,
  TIPOS_EXPERIENCIA,
} from "../types/agente";
import { definicaoDoAgente } from "./registro";

// Memória profissional dos agentes (formação profissional, 2026-12-10). Diferente do conhecimento
// empresarial e da informação externa temporária: é a experiência do PROFISSIONAL (correções,
// procedimentos, estratégias, falhas, conhecimentos, exemplos). Só o proprietário registra e decide
// (RLS); nada é apagado; nada altera instruções, permissões ou competências (ficha versionada).

export const esquemaEfeito = z
  .object({
    dominio: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/)
      .max(120)
      .optional(),
    nome: z.string().trim().min(3).max(120).optional(),
    classificacao: z.string().max(40).optional(),
    excluir: z.boolean().optional(),
  })
  .strict();

export const esquemaNovaExperiencia = z.object({
  agente: z.string().min(1).max(80),
  tipo: z.enum(TIPOS_EXPERIENCIA),
  conteudo: z.string().trim().min(3).max(1000),
  efeito: esquemaEfeito.default({}),
  contextoId: z.uuid().nullable().default(null),
  tarefaId: z.uuid().nullable().default(null),
});

/** Experiências aprovadas visíveis no escopo da transação (o executor usa o escopo do solicitante). */
export async function experienciasAprovadas(
  tx: TransacaoJardis,
  agente: string,
): Promise<ExperienciaAprovada[]> {
  const linhas = await tx
    .select()
    .from(experienciasAgentes)
    .where(
      and(
        eq(experienciasAgentes.agente, agente),
        eq(experienciasAgentes.estado, "aprovada"),
      ),
    )
    .orderBy(desc(experienciasAgentes.decididaEm))
    .limit(200);
  return linhas.map((l) => ({
    id: l.id,
    tipo: l.tipo as TipoExperiencia,
    conteudo: l.conteudo,
    efeito: l.efeito as EfeitoExperiencia,
    aprovadaEm: (l.decididaEm ?? l.criadaEm).toISOString(),
  }));
}

const escopoPlataforma = (usuarioId: string) => ({
  usuarioId,
  contextoId: null,
  modo: "geral" as const,
});

/** Registra uma PROPOSTA de experiência (o RLS recusa quem não é proprietário). */
export async function registrarExperiencia(
  usuarioId: string,
  bruto: z.input<typeof esquemaNovaExperiencia>,
  db?: BancoJardis,
) {
  const e = esquemaNovaExperiencia.parse(bruto);
  const def = definicaoDoAgente(e.agente);
  if (!def?.ficha) throw new Error("Agente sem ficha profissional.");
  if (e.efeito.classificacao && e.tipo !== "correcao")
    throw new Error("Só correções têm efeito de classificação.");
  const [linha] = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .insert(experienciasAgentes)
        .values({
          agente: e.agente,
          tipo: e.tipo,
          conteudo: e.conteudo,
          efeito: e.efeito,
          contextoId: e.contextoId,
          tarefaId: e.tarefaId,
          versaoFicha: def.ficha!.versao,
          autorId: usuarioId,
        })
        .returning(),
    db,
  );
  return linha!;
}

/** Aprova, rejeita ou arquiva (nunca apaga). Só proprietário (RLS). */
export async function decidirExperiencia(
  usuarioId: string,
  id: string,
  decisao: "aprovada" | "rejeitada" | "arquivada",
  motivo: string | null,
  db?: BancoJardis,
) {
  const [linha] = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .update(experienciasAgentes)
        .set({
          estado: decisao,
          decididaPor: usuarioId,
          decididaEm: new Date(),
          motivoDecisao: motivo,
        })
        .where(eq(experienciasAgentes.id, id))
        .returning(),
    db,
  );
  return linha ?? null;
}

/** Todas as experiências de um agente visíveis ao usuário (proprietário vê propostas e histórico). */
export async function listarExperiencias(
  usuarioId: string,
  agente: string,
  db?: BancoJardis,
) {
  return comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .select()
        .from(experienciasAgentes)
        .where(eq(experienciasAgentes.agente, agente))
        .orderBy(desc(experienciasAgentes.criadaEm))
        .limit(200),
    db,
  );
}
