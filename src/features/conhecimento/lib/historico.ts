// Histórico COMERCIAL determinístico: todas as versões de cada atributo (preço, prazo, pedido mínimo,
// disponibilidade…) direto do PostgreSQL, em ordem, com data de registro e origem. Não depende do modelo:
// o 2B recuperava só parte dos valores (ex.: R$ 98 e R$ 95 de quatro registros).
import { and, asc, eq, inArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { TransacaoJardis } from "@/db/connection";
import { entidades, fatos } from "@/db/schema";

import { ATRIBUTOS } from "../constants/tipos";
import { normalizar } from "./texto";
import { formatarValor } from "./validar";

export type VersaoFato = {
  id: string;
  valor: string;
  registradoEm: Date;
  encerradoEm: Date | null;
  origem: string;
};

export type SerieHistorica = {
  contexto: string;
  fornecedor: string;
  objeto: string | null;
  atributo: string;
  rotulo: string;
  versoes: VersaoFato[];
};

const PALAVRAS_DO_ATRIBUTO: Record<string, RegExp> = {
  preco: /\b(preco|precos|valor|valores|custa|custava|custo|custos)\b/,
  prazo_entrega: /\b(prazo|prazos|entrega|entregas)\b/,
  pedido_minimo: /\b(pedido minimo|minimo|minimos|quantidade minima)\b/,
  disponibilidade: /\b(disponibilidade|disponivel|estoque|esgotad\w*)\b/,
  condicao_pagamento:
    /\b(pagamento|pagamentos|boleto|parcel\w*|prazo de pagamento)\b/,
  preco_venda: /\b(preco de venda|precos de venda)\b/,
  valor:
    /\b(mensalidade|mensalidades|valor|valores|honorarios|cobra|cobrava|paga|pagava)\b/,
  vencimento: /\b(vencimento|vencimentos|vence|vencia)\b/,
};

const PEDE_HISTORICO_COMERCIAL =
  /\b(anterior|anteriores|antes|historico|evolucao|variou|variacao|variacoes|mudou|mudaram|mudancas|alteracoes|quais foram|ja foi|ja foram|era|eram|subiu|baixou|aumentou|caiu)\b/;

/** A pergunta pede valores anteriores (histórico) de atributos comerciais? */
export function pedeHistoricoComercial(texto: string): boolean {
  return PEDE_HISTORICO_COMERCIAL.test(normalizar(texto));
}

/** Atributos citados na pergunta (vazio = todos os que têm histórico). */
export function atributosCitados(texto: string): string[] {
  const n = normalizar(texto);
  const citados = Object.entries(PALAVRAS_DO_ATRIBUTO)
    .filter(([, re]) => re.test(n))
    .map(([a]) => a);
  // "Preço" de um serviço contratado é o "valor" (mensalidade): os dois respondem à mesma pergunta.
  if (citados.includes("preco") && !citados.includes("valor"))
    citados.push("valor");
  return citados;
}

/**
 * Entidades cujo histórico interessa, por nível de certeza: as citadas pelo nome ou identificador;
 * sem isso, as achadas pela busca; as só "relacionadas" (outro fornecedor do mesmo produto) por último.
 * Um histórico de entidades que a pergunta não citou seria informação a mais (e confusa).
 */
export function entidadesDoHistorico(
  entidades: Array<{ id: string; motivo: string }>,
): string[] {
  const citadas = entidades.filter((e) =>
    ["menção exata", "identificador (SKU/GTIN)"].includes(e.motivo),
  );
  if (citadas.length) return citadas.map((e) => e.id);
  const achadas = entidades.filter(
    (e) => e.motivo !== "relacionada à entidade citada",
  );
  return (achadas.length ? achadas : entidades).map((e) => e.id);
}

const dono = alias(entidades, "dono_hist");
const objeto = alias(entidades, "objeto_hist");

/** Todas as versões dos atributos das entidades (sujeito ou objeto), cada fato UMA vez. */
export async function historicoDosAtributos(
  tx: TransacaoJardis,
  entidadeIds: string[],
  opcoes: {
    contextos: Array<{ id: string; nome: string }>;
    atributos?: string[];
  },
): Promise<SerieHistorica[]> {
  if (!entidadeIds.length) return [];
  const nomes = new Map(opcoes.contextos.map((c) => [c.id, c.nome]));
  const linhas = await tx
    .select({
      id: fatos.id,
      contextoId: fatos.contextoId,
      entidadeId: fatos.entidadeId,
      objetoId: fatos.objetoId,
      atributo: fatos.atributo,
      valor: fatos.valor,
      origem: fatos.origem,
      validoDe: fatos.validoDe,
      validoAte: fatos.validoAte,
      dono: dono.nome,
      donoTipo: dono.tipo,
      objeto: objeto.nome,
    })
    .from(fatos)
    .innerJoin(dono, eq(dono.id, fatos.entidadeId))
    .leftJoin(objeto, eq(objeto.id, fatos.objetoId))
    .where(
      and(
        or(
          inArray(fatos.entidadeId, entidadeIds),
          inArray(fatos.objetoId, entidadeIds),
        ),
        opcoes.atributos?.length
          ? inArray(fatos.atributo, opcoes.atributos)
          : undefined,
      ),
    )
    .orderBy(asc(fatos.validoDe));

  const series = new Map<string, SerieHistorica>();
  const vistos = new Set<string>();
  for (const l of linhas) {
    if (vistos.has(l.id) || !nomes.has(l.contextoId)) continue;
    vistos.add(l.id);
    const chave = `${l.entidadeId}|${l.objetoId ?? ""}|${l.atributo}`;
    const serie = series.get(chave) ?? {
      contexto: nomes.get(l.contextoId)!,
      fornecedor: l.dono,
      objeto: l.objeto,
      atributo: l.atributo,
      rotulo: ATRIBUTOS[l.atributo]?.rotulo ?? l.atributo,
      versoes: [],
    };
    serie.versoes.push({
      id: l.id,
      valor: formatarValor(l.valor),
      registradoEm: l.validoDe,
      encerradoEm: l.validoAte,
      origem: l.origem,
    });
    series.set(chave, serie);
  }
  return [...series.values()];
}

const ORIGEM: Record<string, string> = {
  conversa: "pela conversa",
  obsidian: "correção no Obsidian",
  agente: "por agente",
  importacao: "por importação",
  sistema: "pelo sistema",
};

const data = (d: Date) =>
  d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/**
 * Texto do histórico. Por texto: lista com data de registro e origem; por voz: uma frase curta.
 * Valores anteriores são marcados como substituídos (não são condições disponíveis hoje).
 */
export function textoDoHistorico(
  series: SerieHistorica[],
  modoVoz: boolean,
): string | null {
  if (!series.length) return null;
  const blocos = series.map((s) => {
    const alvo = s.objeto
      ? `${s.objeto} na ${s.fornecedor}`
      : `${s.fornecedor}`;
    const atual = s.versoes.find((v) => !v.encerradoEm);
    const anteriores = s.versoes.filter((v) => v.encerradoEm);
    if (modoVoz) {
      const antes = anteriores.map((v) => v.valor).join(", ");
      return `${s.rotulo} de ${alvo}: ${antes ? `antes ${antes}; ` : ""}${atual ? `atual ${atual.valor}` : "sem valor atual"}.`;
    }
    const linhas = s.versoes.map((v) =>
      v.encerradoEm
        ? `  - ${v.valor} — registrado em ${data(v.registradoEm)}, ${ORIGEM[v.origem] ?? v.origem}; substituído em ${data(v.encerradoEm)}`
        : `  - **${v.valor} — atual**, registrado em ${data(v.registradoEm)}, ${ORIGEM[v.origem] ?? v.origem}`,
    );
    return `${s.rotulo} — ${alvo} (${s.contexto}):\n${linhas.join("\n")}`;
  });
  if (modoVoz) return blocos.join(" ");
  return `${blocos.join("\n\n")}\n\nOs valores anteriores foram substituídos e não são condições disponíveis hoje. Vigência comercial: não informada.`;
}
