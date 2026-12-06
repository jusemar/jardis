import "server-only";

import { eq } from "drizzle-orm";

import { comEscopo, type EscopoBanco } from "@/db/connection";
import { contextos, tarefas } from "@/db/schema";
import type { Permissao } from "@/features/autenticacao/constants/permissoes";
import { proporComoAgente } from "@/features/conhecimento/lib/servico-conhecimento";
import type { FatoProposto } from "@/features/conhecimento/types/conhecimento";

import type { ResultadoPesquisa } from "../definicoes/pesquisa-fornecedores";

// Incorporação SEGURA de um resultado de pesquisa ao conhecimento oficial (Etapa 12.1, §12).
// - Nada é gravado automaticamente: só quando o responsável escolhe um fornecedor da tarefa.
// - Só entram dados VERIFICADOS NA PÁGINA (nunca o trecho do buscador nem o que faltou).
// - Origem "agente", confirmação "terceiro" (publicado por terceiros), evidência = URL + data + trecho.
// - Usa o mesmo contrato dos agentes (proporComoAgente): fonte mais fraca nunca sobrescreve um fato
//   confirmado pelo proprietário (vira conflito/pergunta), com histórico e autoria.

export class IncorporacaoInvalida extends Error {}

export async function incorporarFornecedor(p: {
  usuarioId: string;
  /** Permissões do usuário no contexto da tarefa (vínculo). */
  permissoes: Set<Permissao>;
  /** Escopo RLS em que a tarefa foi encontrada (Geral ou o contexto dela). */
  escopo: EscopoBanco;
  tarefaId: string;
  indice: number;
}) {
  if (!p.permissoes.has("conhecimento:registrar"))
    throw new IncorporacaoInvalida(
      "Sem permissão para registrar conhecimento.",
    );
  const dados = await comEscopo(p.escopo, async (tx) => {
    const [t] = await tx
      .select()
      .from(tarefas)
      .where(eq(tarefas.id, p.tarefaId));
    if (!t) return null;
    const [c] = await tx
      .select({ id: contextos.id, slug: contextos.slug, nome: contextos.nome })
      .from(contextos)
      .where(eq(contextos.id, t.contextoId));
    return c ? { t, c } : null;
  });
  if (!dados) throw new IncorporacaoInvalida("Tarefa não encontrada.");
  const { t, c } = dados;
  if (t.agente !== "pesquisa-fornecedores" || t.estado !== "concluida")
    throw new IncorporacaoInvalida(
      "Só resultados concluídos da pesquisa de fornecedores podem ser incorporados.",
    );
  const pesquisa = (t.resultado as { dados?: ResultadoPesquisa } | null)?.dados;
  const f = pesquisa?.fornecedores[p.indice];
  if (!pesquisa || !f)
    throw new IncorporacaoInvalida("Fornecedor não encontrado no resultado.");

  const entidade = { tipo: "fornecedor" as const, nome: f.nome };
  const verificados = <T extends { condicao: string }>(xs: T[]) =>
    xs.filter((x) => x.condicao === "verificado_na_pagina");
  const fatos: FatoProposto[] = [
    { entidade, atributo: "site", valor: { tipo: "texto", valor: f.site } },
  ];
  const trechos: string[] = [];
  const email = verificados(f.contatos.emails)[0];
  if (email) {
    fatos.push({
      entidade,
      atributo: "email",
      valor: { tipo: "email", valor: email.valor },
    });
    trechos.push(email.trecho);
  }
  const tel = verificados(f.contatos.telefones)[0];
  if (tel) {
    fatos.push({
      entidade,
      atributo: "telefone",
      valor: { tipo: "telefone", valor: tel.valor },
    });
    trechos.push(tel.trecho);
  }
  const local = verificados(f.localizacao)[0];
  if (local) {
    fatos.push({
      entidade,
      atributo: "localizacao",
      valor: { tipo: "texto", valor: local.valor },
    });
    trechos.push(local.trecho);
  }
  const precos = verificados(f.precosPublicados);
  if (precos.length === 1) {
    const valor = Number(
      precos[0]!.valor.replace(/[^\d,]/g, "").replace(",", "."),
    );
    if (valor > 0) {
      fatos.push({
        entidade,
        objeto: { tipo: "produto", nome: pesquisa.produto },
        atributo: "preco_publicado",
        valor: { tipo: "dinheiro", valor, moeda: "BRL" },
      });
      trechos.push(precos[0]!.trecho);
    }
  }
  const evidencia =
    `Publicado em ${f.site} (consultado em ${pesquisa.pesquisadoEm.slice(0, 10)}, tarefa ${t.id}; informação de terceiro, não é cotação): ${trechos.join(" … ")}`.slice(
      0,
      2000,
    );
  return proporComoAgente(
    {
      id: "pesquisa-fornecedores",
      atuaPor: c,
      capacidades: ["propor_conhecimento"],
    },
    {
      usuarioId: p.usuarioId,
      permissoes: p.permissoes,
      contextos: [c],
      transversal: false,
    },
    fatos,
    { confirmacao: "terceiro", evidencia, conversaId: t.conversaId },
  );
}
