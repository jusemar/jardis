import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq, gt, sql } from "drizzle-orm";

import type { TransacaoJardis } from "@/db/connection";
import { aprovacoes } from "@/db/schema";

import { type AcaoExterna, ACOES_EXTERNAS } from "../types/agente";

// Aprovação humana persistente (Etapa 12.1). Uma aprovação libera EXATAMENTE uma ação: mesma ação, mesmos
// parâmetros, mesmo destinatário, mesma empresa, mesmo responsável, dentro da validade, uma única vez.
// Não existe aprovação genérica, e o agente não cria nem decide aprovações (só pede; a decisão é de uma
// pessoa com `aprovacoes:decidir`, conferida na rota). Nesta etapa nenhuma ação externa está habilitada:
// o mecanismo existe para as próximas (cotações, contatos, compras) e é testado.

/** Serialização canônica (chaves ordenadas em todos os níveis). */
export function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map(
        (k) =>
          `${JSON.stringify(k)}:${canonico((v as Record<string, unknown>)[k])}`,
      )
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}

export function assinaturaDaAcao(a: {
  acao: AcaoExterna;
  parametros: unknown;
  destinatario: string | null;
  contextoId: string;
  responsavelId: string;
}) {
  return createHash("sha256")
    .update(
      canonico([
        a.acao,
        a.parametros,
        a.destinatario,
        a.contextoId,
        a.responsavelId,
      ]),
    )
    .digest("hex");
}

const VALIDADE_MAX_H = 72;

export async function pedirAprovacao(
  tx: TransacaoJardis,
  p: {
    contextoId: string;
    tarefaId: string | null;
    agente: string;
    acao: AcaoExterna;
    parametros: unknown;
    destinatario: string | null;
    responsavelId: string;
    validadeHoras: number;
  },
) {
  if (!ACOES_EXTERNAS.includes(p.acao)) throw new Error("Ação desconhecida.");
  const horas = Math.min(Math.max(p.validadeHoras, 0.1), VALIDADE_MAX_H);
  const [a] = await tx
    .insert(aprovacoes)
    .values({
      contextoId: p.contextoId,
      tarefaId: p.tarefaId,
      agente: p.agente,
      acao: p.acao,
      parametros: p.parametros as object,
      destinatario: p.destinatario,
      assinatura: assinaturaDaAcao(p),
      responsavelId: p.responsavelId,
      validaAte: new Date(Date.now() + horas * 3_600_000),
    })
    .returning();
  return a!;
}

/** Decisão humana (aprovar/negar). Só pendente e dentro da validade. */
export async function decidirAprovacao(
  tx: TransacaoJardis,
  id: string,
  decisao: "aprovada" | "negada",
  usuarioId: string,
) {
  const [a] = await tx
    .update(aprovacoes)
    .set({ estado: decisao, decididaEm: new Date(), decididaPor: usuarioId })
    .where(
      and(
        eq(aprovacoes.id, id),
        eq(aprovacoes.estado, "pendente"),
        gt(aprovacoes.validaAte, sql`now()`),
      ),
    )
    .returning();
  return a ?? null;
}

/**
 * Consome a aprovação da ação EXATA (atômico: uma única vez). Qualquer diferença de parâmetro,
 * destinatário, empresa ou responsável → sem aprovação → a ação não acontece.
 */
export async function consumirAprovacao(
  tx: TransacaoJardis,
  p: {
    acao: AcaoExterna;
    parametros: unknown;
    destinatario: string | null;
    contextoId: string;
    responsavelId: string;
  },
): Promise<boolean> {
  const assinatura = assinaturaDaAcao(p);
  const r = await tx
    .update(aprovacoes)
    .set({ estado: "usada", usadaEm: new Date() })
    .where(
      sql`${aprovacoes.id} = (select id from aprovacoes where assinatura = ${assinatura}
        and estado = 'aprovada' and valida_ate > now() and contexto_id = ${p.contextoId}
        and responsavel_id = ${p.responsavelId} order by criada_em limit 1 for update)`,
    )
    .returning({ id: aprovacoes.id });
  return r.length === 1;
}

export async function listarAprovacoes(tx: TransacaoJardis, limite = 50) {
  return tx
    .select()
    .from(aprovacoes)
    .orderBy(desc(aprovacoes.criadaEm))
    .limit(limite);
}
