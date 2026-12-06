import "server-only";

import { count, inArray, sql } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import { agentes, tarefas } from "@/db/schema";

import {
  type AcessoPermitido,
  emCadaEscopo,
  primeiroEmEscopo,
} from "../lib/escopo-tarefas";
import { definicaoDoAgente } from "../lib/registro";
import { ESTADOS_ATIVOS, listarTarefas, obterTarefa } from "../lib/tarefas";

/** Agentes reais (definição no código + configuração no banco) com as tarefas do usuário. */
export async function listarAgentes(acesso: AcessoPermitido) {
  const config = await comEscopo(
    { usuarioId: acesso.usuario.id, contextoId: null },
    (tx) => tx.select().from(agentes).orderBy(agentes.slug),
  );
  const contagens = await emCadaEscopo(acesso, (tx) =>
    tx
      .select({
        agente: tarefas.agente,
        ativas:
          sql<number>`count(*) filter (where ${inArray(tarefas.estado, ESTADOS_ATIVOS)})`.mapWith(
            Number,
          ),
        total: count(),
        ultima: sql<string | null>`max(${tarefas.criadaEm})::text`,
      })
      .from(tarefas)
      .groupBy(tarefas.agente),
  );
  return config.map((c) => {
    const def = definicaoDoAgente(c.slug);
    const minhas = contagens.filter((x) => x.agente === c.slug);
    return {
      slug: c.slug,
      nome: def?.nome ?? c.nome,
      descricao: def?.descricao ?? "",
      especialidade: def?.especialidade ?? c.especialidade,
      estado: c.estado,
      provedor: c.provedor,
      modelo: c.modelo,
      ferramentas: def?.ferramentas ?? [],
      limites: def?.limites ?? null,
      acoesComAprovacao: def?.acoesComAprovacao ?? [],
      criteriosConclusao: def?.criteriosConclusao ?? [],
      ativas: minhas.reduce((s, x) => s + x.ativas, 0),
      total: minhas.reduce((s, x) => s + x.total, 0),
      ultima:
        minhas
          .map((x) => x.ultima)
          .filter(Boolean)
          .sort()
          .at(-1) ?? null,
    };
  });
}

export async function listarTarefasDoUsuario(acesso: AcessoPermitido) {
  const todas = await emCadaEscopo(acesso, (tx) => listarTarefas(tx, 100));
  return todas
    .sort((a, b) => b.criadaEm.localeCompare(a.criadaEm))
    .slice(0, 100);
}

export async function obterTarefaDoUsuario(
  acesso: AcessoPermitido,
  id: string,
) {
  const r = await primeiroEmEscopo(acesso, (tx) => obterTarefa(tx, id));
  return r?.valor ?? null;
}
