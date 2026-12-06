import "server-only";

import { z } from "zod";

import { normalizar } from "@/features/conhecimento/lib/texto";

import type { DefinicaoAgente } from "../types/agente";
import type {
  FornecedorEncontrado,
  ResultadoPesquisa,
} from "./pesquisa-fornecedores";

// Agente de Análise Comercial (Etapa 12.1): recebe o resultado da pesquisa (colaboração coordenada pelo
// Jardis) e compara SÓ o que foi verificado. Determinístico (sem modelo de linguagem): nada é completado.

export const entradaAnalise = z.object({ tarefaOrigemId: z.string().uuid() });
export type EntradaAnalise = z.infer<typeof entradaAnalise>;

export type AvaliacaoFornecedor = {
  nome: string;
  site: string;
  qualidadeFonte: "alta" | "media" | "baixa";
  motivoQualidade: string;
  completude: number;
  preco: { valor: number; texto: string; condicao: string } | null;
  precoObservacao: string | null;
  lacunas: string[];
  duplicadoDe: string | null;
};

export type ResultadoAnalise = {
  produto: string;
  avaliados: AvaliacaoFornecedor[];
  duplicidades: { grupo: string[]; motivo: string }[];
  comparacaoPrecos: {
    comparaveis: number;
    menor: { nome: string; texto: string } | null;
    maior: { nome: string; texto: string } | null;
    observacao: string;
  };
  recomendacoes: string[];
  limitacoes: string[];
};

const paraNumero = (texto: string) =>
  Number(texto.replace(/[^\d,]/g, "").replace(",", ".")) || null;

/** Chaves que identificam o MESMO fornecedor publicado em domínios diferentes. */
function chavesDeIdentidade(f: FornecedorEncontrado) {
  return [
    ...f.cnpj.map((c) => `cnpj:${c.valor}`),
    ...f.contatos.emails.map((e) => `email:${e.valor}`),
    ...f.contatos.telefones.map((t) => `tel:${t.valor}`),
    ...(f.nomeOrigem === "pagina" ? [`nome:${normalizar(f.nome)}`] : []),
  ];
}

export function analisar(p: ResultadoPesquisa): ResultadoAnalise {
  const limitacoes = [
    "Comparação só entre preços publicados lidos na página; anúncios não são cotações e podem não incluir frete, impostos ou quantidade mínima.",
    "Equivalência de produto não garantida: marca, modelo, material e quantidade do kit podem diferir entre anúncios.",
  ];
  // Duplicidades (mesmo CNPJ, e-mail, telefone ou nome lido na página).
  const dono = new Map<string, string>();
  const duplicidades: ResultadoAnalise["duplicidades"] = [];
  const duplicadoDe = new Map<string, string>();
  for (const f of p.fornecedores)
    for (const k of chavesDeIdentidade(f)) {
      const outro = dono.get(k);
      if (outro && outro !== f.site && !duplicadoDe.has(f.site)) {
        duplicadoDe.set(f.site, outro);
        duplicidades.push({ grupo: [outro, f.site], motivo: k.split(":")[0]! });
      } else if (!outro) dono.set(k, f.site);
    }

  const avaliados: AvaliacaoFornecedor[] = p.fornecedores.map((f) => {
    const verificados = f.precosPublicados.filter(
      (x) => x.condicao === "verificado_na_pagina",
    );
    let preco: AvaliacaoFornecedor["preco"] = null;
    let precoObservacao: string | null = null;
    if (verificados.length === 1) {
      const valor = paraNumero(verificados[0]!.valor);
      if (valor)
        preco = {
          valor,
          texto: verificados[0]!.valor,
          condicao: "publicado na página (anúncio)",
        };
    } else if (verificados.length > 1)
      precoObservacao = `Vários preços na página (${verificados.map((x) => x.valor).join(", ")}): variações do produto; não comparado.`;
    else if (f.precosPublicados.length)
      precoObservacao =
        "Preço só no resumo do buscador (não confirmado na página): não comparado.";
    const lacunas = [...f.naoEncontrado];
    const tem = (b: boolean) => (b ? 1 : 0);
    const completude =
      tem(f.contatos.emails.length + f.contatos.telefones.length > 0) +
      tem(f.localizacao.length > 0) +
      tem(verificados.length > 0) +
      tem(f.condicoesPublicadas.length > 0) +
      tem(f.cnpj.length > 0);
    const qualidadeFonte: AvaliacaoFornecedor["qualidadeFonte"] =
      f.conteudoSuspeito
        ? "baixa"
        : f.vendeOProduto === "sim" && f.nomeOrigem === "pagina"
          ? "alta"
          : "media";
    return {
      nome: f.nome,
      site: f.site,
      qualidadeFonte,
      motivoQualidade: f.conteudoSuspeito
        ? "página com conteúdo suspeito (instruções ignoradas)"
        : qualidadeFonte === "alta"
          ? "site próprio lido; oferece o produto; nome identificado na página"
          : "site próprio lido; oferta do produto ou nome não confirmados",
      completude,
      preco,
      precoObservacao,
      lacunas,
      duplicadoDe: duplicadoDe.get(f.site) ?? null,
    };
  });

  const comparaveis = avaliados.filter((a) => a.preco && !a.duplicadoDe);
  const ordenados = [...comparaveis].sort(
    (a, b) => a.preco!.valor - b.preco!.valor,
  );
  const comparacaoPrecos: ResultadoAnalise["comparacaoPrecos"] = {
    comparaveis: comparaveis.length,
    menor: ordenados[0]
      ? { nome: ordenados[0].nome, texto: ordenados[0].preco!.texto }
      : null,
    maior:
      ordenados.length > 1
        ? {
            nome: ordenados.at(-1)!.nome,
            texto: ordenados.at(-1)!.preco!.texto,
          }
        : null,
    observacao:
      comparaveis.length >= 2
        ? "Faixa de preços publicados entre fornecedores com um único preço do produto na página."
        : "Preços comparáveis insuficientes (menos de dois fornecedores com um único preço verificado).",
  };

  const ranking = avaliados
    .filter((a) => !a.duplicadoDe && a.qualidadeFonte !== "baixa")
    .sort(
      (a, b) =>
        b.completude - a.completude ||
        (a.preco?.valor ?? Infinity) - (b.preco?.valor ?? Infinity),
    );
  const recomendacoes = ranking.slice(0, 3).map((a, i) => {
    const partes = [
      a.preco ? `preço publicado ${a.preco.texto}` : null,
      a.lacunas.length
        ? `falta: ${a.lacunas.join(", ")}`
        : "dados públicos completos",
    ].filter(Boolean);
    return `${i + 1}. ${a.nome} (${a.site}) — ${partes.join("; ")}.`;
  });
  if (recomendacoes.length)
    recomendacoes.push(
      "Próximo passo sugerido (exige autorização, Etapa 12.2): pedir cotação formal aos primeiros da lista, informando quantidade e local de entrega.",
    );
  return {
    produto: p.produto,
    avaliados,
    duplicidades,
    comparacaoPrecos,
    recomendacoes,
    limitacoes,
  };
}

export const agenteAnaliseComercial: DefinicaoAgente<EntradaAnalise> = {
  slug: "analise-comercial",
  nome: "Análise Comercial",
  descricao:
    "Compara os resultados da pesquisa: duplicidades, preços publicados equivalentes, lacunas, qualidade das fontes e recomendações.",
  especialidade: "Análise e comparação de informações comerciais",
  objetivos: [
    "Organizar e deduplicar fornecedores",
    "Comparar preços publicados só quando comparáveis",
    "Apontar lacunas e a qualidade de cada fonte",
    "Recomendar próximos passos sem inventar dados",
  ],
  instrucoes:
    "Análise determinística: usa apenas os dados verificados da tarefa de origem.",
  ferramentas: [],
  dominios: ["fornecedores", "compras", "produtos"],
  conhecimento: "nenhum",
  permissoesExigidas: ["tarefas:solicitar"],
  acoesComAprovacao: [],
  limites: {
    maxSegundos: 60,
    maxBuscas: 0,
    maxPaginas: 0,
    maxChamadasModelo: 0,
  },
  criteriosConclusao: [
    "Todos os fornecedores avaliados",
    "Comparações e recomendações só com dados verificados",
  ],
  etapas: [
    "Carregar a pesquisa",
    "Identificar duplicidades e comparar",
    "Preparar recomendações",
  ],
  parametros: entradaAnalise,

  async executar(ctx) {
    const origem = await ctx.etapa("Carregar a pesquisa", async () => {
      const r = (await ctx.resultadoDaTarefa(
        ctx.parametros.tarefaOrigemId,
      )) as { dados?: ResultadoPesquisa } | null;
      if (!r?.dados?.fornecedores)
        throw new Error("Resultado da pesquisa de origem indisponível.");
      return r.dados;
    });
    const analise = await ctx.etapa(
      "Identificar duplicidades e comparar",
      async () => analisar(origem),
    );
    await ctx.etapa("Preparar recomendações", async () => {
      await ctx.evento(
        "analise",
        `${analise.avaliados.length} fornecedor(es) avaliados; ${analise.duplicidades.length} duplicidade(s); ${analise.comparacaoPrecos.comparaveis} preço(s) comparável(is).`,
      );
    });
    const c = analise.comparacaoPrecos;
    const resumo = [
      `Análise comercial de ${analise.produto}: ${analise.avaliados.length} fornecedor(es) avaliados${analise.duplicidades.length ? `, ${analise.duplicidades.length} duplicidade(s) identificada(s)` : ""}.`,
      c.comparaveis >= 2
        ? `Preços publicados comparáveis: de ${c.menor!.texto} (${c.menor!.nome}) a ${c.maior!.texto} (${c.maior!.nome}).`
        : c.comparaveis === 1
          ? `Só um preço publicado comparável: ${c.menor!.texto} (${c.menor!.nome}).`
          : "Não há preços publicados suficientes para comparar.",
      analise.recomendacoes.length
        ? `Prioridade para cotação: ${analise.recomendacoes
            .slice(0, 3)
            .map((r) => r.replace(/^\d+\.\s/, "").split(" (")[0])
            .join(", ")}.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    return { resumo, dados: analise, fontes: [] };
  },
};
