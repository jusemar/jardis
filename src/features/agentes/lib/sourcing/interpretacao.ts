// Interpretação natural de um pedido de pesquisa de fornecedores (formação profissional do agente 01,
// 2026-12-10). Puro e determinístico: o que o especialista em sourcing entende de uma frase simples —
// objetivo, produto/segmento, tipo de fornecedor, localizações, restrições, informações esperadas e as
// premissas adotadas quando algo não foi dito. Sem regras por segmento (nada específico de motopeças).
import { normalizar } from "@/features/conhecimento/lib/texto";

import {
  classificarTrecho,
  interpretarLugares,
  type ResultadoLugares,
  UFS,
} from "./geografia";

export const TIPOS_FORNECEDOR = [
  "fabricante",
  "distribuidor",
  "atacadista",
  "importador",
  "varejista",
  "prestador",
  "representante",
] as const;
export type TipoFornecedor = (typeof TIPOS_FORNECEDOR)[number];
/** O que o usuário pediu: um tipo específico ou "fornecedor" (qualquer fornecimento para empresas). */
export type TipoPedido = TipoFornecedor | "fornecedor";

export const ROTULO_TIPO: Record<TipoPedido | "indeterminado", string> = {
  fabricante: "fabricante",
  distribuidor: "distribuidor",
  atacadista: "atacadista",
  importador: "importador",
  varejista: "varejista (loja)",
  prestador: "prestador de serviços",
  representante: "representante comercial",
  fornecedor: "fornecedor (fabricante, distribuidor, atacadista ou importador)",
  indeterminado: "tipo não identificado",
};

export type Localizacao = {
  /** Cidade (ou região/estado) como deve aparecer nas consultas e na verificação. */
  nome: string;
  uf: string | null;
  /** true quando é só um estado (UF) ou o país. */
  ampla: boolean;
};

export type Interpretacao = {
  objetivo: "localizar_fornecedores";
  produto: string;
  tipo: TipoPedido;
  localizacoes: Localizacao[];
  restricoes: string[];
  /** Análise comercial (comparação, preços, cotação) pedida EXPLICITAMENTE na mensagem. */
  analise: boolean;
  /** Informações além do padrão que o usuário pediu (preço, CNPJ, prazo…). */
  informacoesExtras: string[];
  /** Premissas profissionais adotadas para o que não foi dito. */
  premissas: string[];
  /**
   * Localização provavelmente errada (ex.: transcrição “Belo Horizonte de Contagem”): perguntar ANTES de
   * pesquisar. O trecho original fica preservado para diagnóstico.
   */
  esclarecimento?: {
    pergunta: string;
    trechoOriginal: string;
    sugestao: string;
  };
};

// Famílias de palavras que indicam o TIPO pedido (normalizadas). Ordem = prioridade quando há várias.
const TIPO_NO_PEDIDO: [TipoPedido, RegExp][] = [
  [
    "fabricante",
    /\b(fabricantes?|fabricas?|industrias?|quem fabrica|que fabricam?|fabricam)\b/,
  ],
  [
    "importador",
    /\b(importador(?:es|as?)?|importadoras?|quem importa|que importam?)\b/,
  ],
  [
    "distribuidor",
    /\b(distribuidor(?:es|as?)?|distribuidoras?|quem distribui|que distribuem?)\b/,
  ],
  ["atacadista", /\b(atacadistas?|no atacado|atacado)\b/],
  [
    "representante",
    /\b(representantes?(?: comerciais| comercial)?|representacao comercial)\b/,
  ],
  [
    "prestador",
    /\b(prestador(?:es|as?)? de servicos?|prestadoras? de servicos?|empresas? de servicos? de|servicos? de)\b/,
  ],
  ["varejista", /\b(lojas?|varejistas?|varejo)\b/],
  [
    "fornecedor",
    /\b(fornecedor(?:es|as?)?|fornecedoras?|quem vende|quem revende|que vendem?|onde comprar|revendedor(?:es|as?)?)\b/,
  ],
];

/** Marcadores do substantivo/expressão que introduz o produto (na frase ORIGINAL, sem normalizar). */
const INTRODUTOR =
  /\b(fornecedor(?:es|as?)?|fornecedoras?|distribuidor(?:es|as?)?|distribuidoras?|fabricantes?|f[aá]bricas?|ind[uú]strias?|atacadistas?|importador(?:es|as?)?|importadoras?|varejistas?|lojas?|revendedor(?:es|as?)?|representantes?(?:\s+comerciais|\s+comercial)?|prestador(?:es|as?)?\s+de\s+servi[cç]os?|empresas?\s+de\s+servi[cç]os?|quem\s+(?:vende|revende|fabrica|distribui|importa|fornece)|onde\s+comprar)\b/i;

const PEDIDO_DE_ANALISE =
  /\b(compar\w*|cotac\w*|cote\w*|orcament\w*|preco\w*|valor(?:es)?|melhor(?:es)? (?:opc\w*|preco\w*|fornecedor\w*|condic\w*)|analis\w*|avali\w*|negoci\w*|mais barat\w*|custo\w*)\b/;

const EXTRAS: [RegExp, string][] = [
  [/\bprecos?\b|\bvalor(?:es)?\b/, "preços publicados"],
  [/\bcnpj\b/, "CNPJ"],
  [/\bprazos?\b/, "prazo de entrega"],
  [/\bfrete\b/, "frete"],
  [/\bpedido minimo|compra minima|quantidade minima/, "pedido mínimo"],
  [/\be-?mail\w*/, "e-mail"],
];

const EMPRESA_NO_PEDIDO =
  /\s*,?\s+(?:para|pra|da|do|na|no)\s+(?:a\s+|o\s+)?(?:empresa\s+|companhia\s+)?(?:nooo|netviu|vincis|jaaa)\b[^,;]*/gi;

/** Uma localização citada ("BH", "Contagem", "Contagem - MG", "Minas Gerais", "Brasil"). */
export function lerLocalizacao(bruto: string): Localizacao | null {
  return classificarTrecho(bruto)?.lugar ?? null;
}

type LugaresSeparados = {
  resto: string;
  lugares: Localizacao[];
  premissas: string[];
  esclarecimento?: ResultadoLugares["esclarecimento"];
};

/**
 * Separa a parte de LUGAR do fim do trecho ("motopeças nas cidades de BH e Contagem, em MG"). Testa cada
 * preposição da esquerda para a direita e fica com a primeira em que TODOS os trechos são lugares
 * conhecidos (IBGE, estado, país, região) — ou que pede esclarecimento; sem nenhuma assim, usa a última
 * preposição (lugar desconhecido pesquisado como escrito, ex.: exterior).
 */
function separarLugares(trecho: string): LugaresSeparados {
  const re =
    /\s+(?:em|no|na|nos|nas|de toda|por todo|por toda)\s+(?=[^,;]+(?:\s*(?:[,;]|\be\b|\bou\b)\s*[^,;]+)*$)/gi;
  const posicoes = [...trecho.matchAll(re)];
  let reserva: LugaresSeparados | null = null;
  for (const m of posicoes) {
    const r = interpretarLugares(trecho.slice(m.index! + m[0].length));
    if (!r) continue;
    const separado = {
      resto: trecho.slice(0, m.index).trim(),
      lugares: r.lugares,
      premissas: r.premissas,
      ...(r.esclarecimento ? { esclarecimento: r.esclarecimento } : {}),
    };
    const desconhecido = r.premissas.some((x) => /não consta na base/.test(x));
    if (!desconhecido) return separado;
    reserva = separado;
  }
  return reserva ?? { resto: trecho, lugares: [], premissas: [] };
}

/** Restrições explícitas: "que entregam em…", "com pronta entrega", "sem marketplaces", "importados". */
function separarRestricoes(trecho: string): {
  resto: string;
  restricoes: string[];
} {
  const restricoes: string[] = [];
  let resto = trecho;
  for (const re of [
    /\s+(?:que|com|sem|apenas|somente|só)\s+(?!vend|fabric|distribu|import|forne|ofere|trabalh)[^,;]{3,80}$/i,
    /\s+no atacado\b/i,
  ]) {
    const m = re.exec(resto);
    if (!m) continue;
    restricoes.push(m[0].trim().replace(/[.!?]+$/, ""));
    resto = (
      resto.slice(0, m.index) + resto.slice(m.index + m[0].length)
    ).trim();
  }
  return { resto, restricoes };
}

/**
 * Interpreta o pedido. Devolve null quando não há produto/segmento identificável (a única ambiguidade
 * que impede uma pesquisa útil). Localização ausente, tipo genérico etc. viram premissas declaradas.
 */
export function interpretarPedido(texto: string): Interpretacao | null {
  const frase = texto
    // "Cidade (UF)" → "Cidade - UF" (forma comum de escrever a localidade).
    .replace(/\s*\(([A-Za-z]{2})\)/g, (m, uf: string) =>
      UFS.includes(uf.toUpperCase()) ? ` - ${uf.toUpperCase()}` : m,
    )
    .replace(/^\s*(ol[áa],?\s*|oi,?\s*)?jardis[\s,:;!.-]+/i, "")
    .replace(EMPRESA_NO_PEDIDO, "")
    // Ação seguinte ("… e compare os preços", ", comparando preços") não é produto: só indica análise.
    .replace(
      /\s*(?:,\s*|\s+e\s+(?:depois\s+|também\s+)?|\s+para\s+)(?:compar|cot[ae]|analis|avali|negoci|orç|me\s+(?:diga|mostre|passe|envie|traga))[\p{L}]*\b.*$/iu,
      "",
    )
    .replace(/[.!?]+\s*$/, "")
    .trim();
  const n = normalizar(frase);
  const tipo = TIPO_NO_PEDIDO.find(([, re]) => re.test(n))?.[0] ?? "fornecedor";
  const m = INTRODUTOR.exec(frase);
  if (!m) return null;
  let resto = frase.slice(m.index + m[0].length);
  // Ex.: "fabricantes e distribuidores de X": pula outros substantivos de tipo encadeados.
  resto = resto.replace(
    new RegExp(`^(?:\\s*(?:,|e|ou)\\s*${INTRODUTOR.source})+`, "i"),
    "",
  );
  resto = resto
    .replace(
      /^\s*(?:de|do|da|dos|das|para|pra|que\s+(?:vend\w*|fornec\w*|ofere\w*|trabalh\w*\s+com|fabric\w*|distribu\w*|import\w*))\s+/i,
      "",
    )
    .trim();
  // Lugar no fim ("… em BH e Contagem"); se não houver, restrição no fim ("… em Recife que entregam
  // no interior") e depois o lugar.
  let l = separarLugares(resto);
  let r: { resto: string; restricoes: string[] };
  let base: string;
  if (l.lugares.length || l.esclarecimento) {
    r = separarRestricoes(l.resto);
    base = r.resto;
  } else {
    r = separarRestricoes(resto);
    l = separarLugares(r.resto);
    base = l.resto;
  }
  const produto = base
    .replace(/\s+/g, " ")
    .replace(/^(?:a|o|os|as)\s+/i, "")
    .trim()
    .slice(0, 150);
  if (normalizar(produto).length < 3) return null;
  const restricoes = r.restricoes;

  const premissas: string[] = [];
  let tipoFinal: TipoPedido = tipo;
  if (tipoFinal === "fornecedor" && restricoes.some((x) => /atacado/i.test(x)))
    tipoFinal = "atacadista";
  if (tipoFinal === "fornecedor")
    premissas.push(
      "Tipo de fornecedor não especificado: considerei fabricantes, distribuidores, atacadistas e importadores (fornecimento para empresas); lojas de varejo aparecem à parte.",
    );
  if (!l.lugares.length && !l.esclarecimento)
    premissas.push(
      "Localização não informada: pesquisa no Brasil, sem filtro de cidade.",
    );
  premissas.push(...l.premissas);
  const nn = normalizar(texto);
  const analise = PEDIDO_DE_ANALISE.test(nn);
  const informacoesExtras = EXTRAS.filter(([re]) => re.test(nn)).map(
    ([, x]) => x,
  );
  if (!analise)
    premissas.push(
      "Objetivo: localizar fornecedores. Comparação de preços e análise comercial não foram pedidas.",
    );
  return {
    objetivo: "localizar_fornecedores",
    produto,
    tipo: tipoFinal,
    localizacoes: l.lugares,
    ...(l.esclarecimento ? { esclarecimento: l.esclarecimento } : {}),
    restricoes,
    analise,
    informacoesExtras,
    premissas,
  };
}

export function rotuloLocalizacao(l: Localizacao) {
  return l.uf && l.nome !== l.uf && !l.ampla ? `${l.nome} (${l.uf})` : l.nome;
}

/** Descrição curta do pedido: "distribuidores de motopeças em Belo Horizonte (MG) e Contagem". */
export function descreverPedido(
  i: Pick<Interpretacao, "tipo" | "produto" | "localizacoes">,
) {
  const plural: Record<TipoPedido, string> = {
    fornecedor: "fornecedores",
    fabricante: "fabricantes",
    distribuidor: "distribuidores",
    atacadista: "atacadistas",
    importador: "importadores",
    varejista: "lojas",
    prestador: "prestadores de serviços",
    representante: "representantes comerciais",
  };
  const onde = i.localizacoes.length
    ? ` em ${i.localizacoes
        .map(rotuloLocalizacao)
        .join(", ")
        .replace(/, ([^,]*)$/, " e $1")}`
    : "";
  return `${plural[i.tipo]} de ${i.produto}${onde}`;
}

// ---------------------------------------------------------------------------------------------------
// Compatibilidade entre o tipo pedido e o tipo encontrado.

export type Compatibilidade =
  "compativel" | "parcial" | "incompativel" | "indeterminada";

const COMPATIVEIS: Record<
  TipoPedido,
  { sim: TipoFornecedor[]; parcial: TipoFornecedor[] }
> = {
  fornecedor: {
    sim: [
      "fabricante",
      "distribuidor",
      "atacadista",
      "importador",
      "representante",
    ],
    parcial: ["varejista"],
  },
  distribuidor: {
    sim: ["distribuidor", "atacadista"],
    parcial: ["importador", "fabricante", "representante"],
  },
  atacadista: {
    sim: ["atacadista", "distribuidor"],
    parcial: ["fabricante", "importador"],
  },
  fabricante: { sim: ["fabricante"], parcial: ["importador"] },
  importador: { sim: ["importador"], parcial: ["distribuidor", "atacadista"] },
  varejista: { sim: ["varejista"], parcial: ["atacadista", "distribuidor"] },
  prestador: { sim: ["prestador"], parcial: [] },
  representante: { sim: ["representante"], parcial: ["distribuidor"] },
};

export function compatibilidade(
  pedido: TipoPedido,
  encontrado: TipoFornecedor | "indeterminado",
): Compatibilidade {
  if (encontrado === "indeterminado") return "indeterminada";
  const c = COMPATIVEIS[pedido];
  return c.sim.includes(encontrado)
    ? "compativel"
    : c.parcial.includes(encontrado)
      ? "parcial"
      : "incompativel";
}
