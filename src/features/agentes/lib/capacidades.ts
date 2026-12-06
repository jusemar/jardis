import "server-only";

import { comEscopo } from "@/db/connection";
import { agentes } from "@/db/schema";
import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import { responsaveisPeloDominio } from "@/features/conhecimento/lib/interpretar";
import type { EscopoConversa } from "@/features/contextos/lib/exigir-escopo-conversa";

import type { DefinicaoAgente } from "../types/agente";
import {
  type DisponibilidadeAgente,
  type SituacaoAgente,
  textoDasCapacidades,
  topicosDaCapacidade,
} from "./capacidades-texto";
import { AGENTES } from "./registro";

export {
  perguntaSobreCapacidade,
  topicosDaCapacidade,
} from "./capacidades-texto";

// Respostas sobre o que o Jardis consegue fazer (2026-12-06). A fonte oficial é o REGISTRO de agentes
// (código), o estado operacional na tabela `agentes`, o executor e as permissões do usuário NAQUELE
// contexto — nunca o conhecimento interno do modelo (o 2B inventava "não tenho acesso a nada" ou
// respondia com o aviso de compras). Pergunta sobre capacidade não cria tarefa.

function situacaoDoAgente(
  a: DefinicaoAgente<unknown>,
  estado: string | undefined,
  acesso: EscopoConversa,
): SituacaoAgente {
  if (!a.reconhecimento) return "colaboracao";
  if (process.env.JARDIS_AGENTES === "desligado" || estado !== "ativo")
    return "indisponivel";
  const empresas = acesso.contextos.filter((c) => c.tipo === "empresa");
  const contexto =
    a.dominios.flatMap((d) => responsaveisPeloDominio(d, empresas)).at(0) ??
    (empresas.length === 1 ? empresas[0] : undefined);
  if (!contexto) return "sem_permissao";
  const p = permissoesEfetivas(acesso.papel, contexto.papel);
  return ["tarefas:solicitar" as const, ...a.permissoesExigidas].every((x) =>
    p.has(x),
  )
    ? "disponivel"
    : "sem_permissao";
}

/** Resposta do CÓDIGO a uma pergunta sobre capacidades, com o estado real de cada recurso. */
export async function responderCapacidade(
  acesso: EscopoConversa,
  texto: string,
  modoVoz: boolean,
): Promise<{ resposta: string; metadados: Record<string, unknown> }> {
  const estados = new Map<string, string>();
  try {
    const linhas = await comEscopo(
      {
        usuarioId: acesso.usuarioId,
        contextoId: acesso.contexto?.id ?? null,
        modo: acesso.modo,
      },
      (tx) =>
        tx.select({ slug: agentes.slug, estado: agentes.estado }).from(agentes),
    );
    for (const l of linhas) estados.set(l.slug, l.estado);
  } catch (erro) {
    console.error("[capacidades] estado dos agentes", (erro as Error).message);
  }
  const lista: DisponibilidadeAgente[] = (
    AGENTES as unknown as DefinicaoAgente<unknown>[]
  ).map((a) => ({
    slug: a.slug,
    nome: a.nome,
    descricao: a.descricao,
    situacao: situacaoDoAgente(a, estados.get(a.slug), acesso),
  }));
  const topicos = topicosDaCapacidade(texto);
  return {
    resposta: textoDasCapacidades(topicos, lista, modoVoz),
    metadados: {
      modo: "capacidades",
      topicos,
      agentes: lista.map((a) => ({ slug: a.slug, situacao: a.situacao })),
    },
  };
}
