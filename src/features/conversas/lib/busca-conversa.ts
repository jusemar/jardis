// ESTADO DA CONVERSA (2026-12-13): o pedido em andamento, guardado em PARTES (quem, produto, itens, finalidade,
// restrições, lugares) nos metadados de cada resposta, com ou sem pesquisa feita. `interpretar-turno.ts`
// decide o que cada mensagem muda nele; aqui ficam a estrutura, os lugares citados e o texto da busca.
// Sem "server-only": funções puras, testadas sem rede.
import { z } from "zod";

import {
  classificarTrecho,
  municipioParecido,
} from "@/features/agentes/lib/sourcing/geografia";
import { ECOSSISTEMA } from "@/features/conhecimento/constants/ecossistema";
import { normalizar } from "@/features/conhecimento/lib/texto";
import type { ResultadoPesquisa } from "@/features/pesquisa/lib/tipos";

const esquemaLugar = z.object({
  nome: z.string().max(80),
  uf: z.string().length(2).nullable(),
  /** Estado, região ou país: não há cidade a confirmar. */
  ampla: z.boolean(),
});
export type LugarDaBusca = z.infer<typeof esquemaLugar>;

export const esquemaBusca = z.object({
  /** Quem se procura ("distribuidores"). */
  quem: z.string().min(1).max(80),
  /** De quê ("informática", "peças de informática"). */
  produto: z.string().max(80).nullable(),
  itens: z.array(z.string().max(40)).max(8),
  /** "para revenda", "para uso próprio"… */
  finalidade: z.string().max(60).nullable(),
  /** "que vendem no atacado", "gratuitos": condições ditas depois, somadas ao pedido. */
  restricoes: z.array(z.string().max(100)).max(5).default([]),
  /** Vazio = nenhum lugar dito (informação que não depende de lugar). */
  lugares: z.array(esquemaLugar).max(5),
});
export type Busca = z.infer<typeof esquemaBusca>;

/** O que aconteceu com a pesquisa do turno (nunca "feita" sem resultado devolvido pela central). */
export const ESTADOS_DA_PESQUISA = [
  "concluida",
  "sem_evidencia",
  "sem_resultados",
  "indisponivel",
  "bloqueada",
  "nao_iniciada",
] as const;
export type EstadoDaPesquisa = (typeof ESTADOS_DA_PESQUISA)[number];

const esquemaEstado = z.object({
  busca: esquemaBusca,
  /** Lugares já pedidos nesta conversa, do mais antigo ao mais novo ("e naquela outra cidade?"). */
  lugaresCitados: z.array(esquemaLugar).max(8).default([]),
  execucao: z.enum(ESTADOS_DA_PESQUISA).default("nao_iniciada"),
  /** O Jardis perguntou antes de pesquisar: qual cidade, ou se a palavra foi bem ouvida. */
  pendente: z
    .object({ tipo: z.enum(["cidade", "confirmar"]), busca: esquemaBusca })
    .optional(),
  /** Respostas seguidas sem tratar deste pedido. */
  idade: z.number().int().min(0).default(0),
});
export type EstadoConversa = z.infer<typeof esquemaEstado>;

/** O que o turno recebe das respostas anteriores desta conversa. */
export type BuscaAnterior = Partial<Omit<EstadoConversa, "busca">> & {
  busca: Busca;
  /** A última resposta perguntou se podia ampliar para este lugar. */
  ampliarPara?: LugarDaBusca;
};

const NOME_UF: Record<string, string> = {
  AC: "Acre",
  AL: "Alagoas",
  AM: "Amazonas",
  AP: "Amapá",
  BA: "Bahia",
  CE: "Ceará",
  DF: "Distrito Federal",
  ES: "Espírito Santo",
  GO: "Goiás",
  MA: "Maranhão",
  MG: "Minas Gerais",
  MS: "Mato Grosso do Sul",
  MT: "Mato Grosso",
  PA: "Pará",
  PB: "Paraíba",
  PE: "Pernambuco",
  PI: "Piauí",
  PR: "Paraná",
  RJ: "estado do Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RO: "Rondônia",
  RR: "Roraima",
  RS: "Rio Grande do Sul",
  SC: "Santa Catarina",
  SE: "Sergipe",
  SP: "estado de São Paulo",
  TO: "Tocantins",
};

export const nomeDaUf = (uf: string) => NOME_UF[uf] ?? uf;

export const e = (l: string[]) =>
  l.length <= 1 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} e ${l.at(-1)}`;
/** Minúsculas e sem acentos, MANTENDO a pontuação (`normalizar` a remove, e aqui ela separa cidade e UF). */
export const dobrar = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const palavras = (t: string) =>
  normalizar(t)
    .split(/[^a-z0-9]+/)
    .filter(
      (p) =>
        p.length >= 2 &&
        !/^(de|do|da|dos|das|em|no|na|para|pra|com|ou|os|as|um|uma|que|produtos?|pecas?|itens|artigos|materia(l|is))$/.test(
          p,
        ),
    );

// ---- lugares --------------------------------------------------------------------------------------

const PREPOSICAO_DE_LUGAR =
  /(?<![\p{L}])(?:(?<fraca>de|do|da|para)|(?<artigo>no|na|nos|nas)|em|[eé](?=\s+as?\s+cidades?\s))\s+(?<cidade>(?:as?\s+)?(?:cidades?|munic[ií]pios?)\s+(?:de|do|da)\s+)?/giu;
/** "no Rio de Janeiro", "no Recife": com artigo, só estados e as poucas cidades que o usam ("no Natal" é data). */
const CIDADE_COM_ARTIGO = /^(?:rio|recife|guaruja|crato|cabo)\b/;

type LugarLido = { lugar: LugarDaBusca; fim: number };

/** Lê UM lugar a partir de `inicio`: a sequência mais longa de palavras que é município, estado, região ou Brasil. */
function lerLugar(
  texto: string,
  inicio: number,
  o: { fraca: boolean; artigo: boolean; cidade: boolean; uf?: string | null },
): LugarLido | null {
  const palavrasDoTrecho = [
    ...texto.slice(inicio).matchAll(/[\p{L}'’]+(?:-[\p{L}'’]+)*/gu),
  ].slice(0, 6);
  let seguidas = 0;
  while (
    seguidas < palavrasDoTrecho.length &&
    (seguidas
      ? /^\s+$/.test(
          texto.slice(
            inicio +
              palavrasDoTrecho[seguidas - 1]!.index +
              palavrasDoTrecho[seguidas - 1]![0].length,
            inicio + palavrasDoTrecho[seguidas]!.index,
          ),
        )
      : palavrasDoTrecho[0]!.index === 0)
  )
    seguidas++;
  for (let n = seguidas; n > 0; n--) {
    const ultima = palavrasDoTrecho[n - 1]!;
    const fim = inicio + ultima.index + ultima[0].length;
    const trecho = texto.slice(inicio, fim);
    if (/^(?:de|do|da|e|em|a|o|as|os)$/i.test(palavrasDoTrecho[0]![0])) break;
    if (/\s(?:de|do|da|e|em|a|o)$/i.test(trecho)) continue;
    const c = classificarTrecho(trecho);
    if (!c?.lugar) continue;
    const maiuscula = /^\p{Lu}/u.test(trecho);
    const mesmaUf = !!o.uf && !!c.candidatos?.some((m) => m.uf === o.uf);
    if (c.tipo === "municipio") {
      if (
        o.artigo &&
        !o.cidade &&
        !c.apelido &&
        !CIDADE_COM_ARTIGO.test(dobrar(trecho))
      )
        continue;
      // "distribuidores de Contagem" sim; "fornecedor de areia" (Areia, PB) não.
      if (o.fraca && !o.cidade && !c.apelido && !maiuscula && !mesmaUf)
        continue;
      const uf = c.lugar.uf ?? (mesmaUf ? o.uf! : null);
      return { lugar: { nome: c.lugar.nome, uf, ampla: false }, fim };
    }
    if (
      (c.tipo === "estado" || c.tipo === "pais" || c.tipo === "regiao") &&
      !(o.fraca && c.tipo !== "pais" && !maiuscula) &&
      !(
        c.tipo === "estado" &&
        trecho.length === 2 &&
        trecho !== trecho.toUpperCase()
      )
    )
      return { lugar: { ...c.lugar }, fim };
    // Grafia quase igual a um município ("Bel Horizonte"): só com duas palavras ou "cidade de".
    if (
      c.tipo === "desconhecido" &&
      (!o.fraca || o.cidade) &&
      (n === 2 || o.cidade) &&
      maiuscula
    ) {
      const parecido = municipioParecido(trecho);
      if (parecido) return { lugar: { ...parecido, ampla: false }, fim };
    }
  }
  return null;
}

/** Vários lugares seguidos: "Contagem e BH", "Betim, Contagem e Sabará", "Contagem - MG". */
function lerLista(
  texto: string,
  inicio: number,
  o: Parameters<typeof lerLugar>[2],
): { lugares: LugarDaBusca[]; fim: number } | null {
  const primeiro = lerLugar(texto, inicio, o);
  if (!primeiro) return null;
  const lugares = [primeiro.lugar];
  let { fim } = primeiro;
  for (;;) {
    const m =
      /^\s*(?:,\s*(?:e\s+|ou\s+)?|\s(?:e|ou)\s+|[-/(]\s*)(?:tamb[eé]m\s+)?(?:em\s+|no\s+|na\s+|de\s+)?(?:(?:a\s+)?cidade\s+de\s+)?/iu.exec(
        texto.slice(fim),
      );
    const proximo =
      m &&
      lerLugar(texto, fim + m[0].length, {
        ...o,
        fraca: false,
        artigo: false,
        uf: lugares[0]!.uf,
      });
    if (!m || !proximo) break;
    const doMesmoEstado =
      proximo.lugar.ampla &&
      proximo.lugar.uf &&
      lugares.some((l) => !l.ampla && (l.uf === proximo.lugar.uf || !l.uf));
    // "Contagem, Minas Gerais": o estado qualifica as cidades.
    if (doMesmoEstado) for (const l of lugares) l.uf ??= proximo.lugar.uf;
    else lugares.push(proximo.lugar);
    fim =
      proximo.fim + (/^\s*\)/.exec(texto.slice(proximo.fim))?.[0].length ?? 0);
  }
  return { lugares: lugares.slice(0, 5), fim };
}

/** Lugares ditos no texto e o texto sem eles. `uf`: estado do pedido em andamento (desfaz homônimos). */
export function lugaresCitados(
  texto: string,
  uf?: string | null,
): { lugares: LugarDaBusca[]; resto: string } {
  const re = new RegExp(PREPOSICAO_DE_LUGAR.source, PREPOSICAO_DE_LUGAR.flags);
  let achado: { lugares: LugarDaBusca[]; inicio: number; fim: number } | null =
    null;
  for (let m = re.exec(texto); m; m = re.exec(texto)) {
    const lista = lerLista(texto, m.index + m[0].length, {
      fraca: !!m.groups!.fraca,
      // "museu do Ipiranga" não é o município: cidade quase nunca leva artigo.
      artigo: !!m.groups!.artigo || /^d[oa]$/i.test(m.groups!.fraca ?? ""),
      cidade: !!m.groups!.cidade,
      uf,
    });
    if (lista) {
      // "que são da cidade de Contagem", "que tem em BH": o verbo de ligação sai junto.
      const ligacao =
        /,?\s*(?:que\s+)?(?:s[aã]o|tem|t[eê]m|h[aá]|exist\p{L}*|fica\p{L}*|esteja\p{L}*|est[aã]o|atend\p{L}*|atua\p{L}*)?(?:\s+l[aá])?\s*$/iu.exec(
          texto.slice(0, m.index),
        );
      achado = {
        lugares: lista.lugares,
        inicio: ligacao ? ligacao.index : m.index,
        fim: lista.fim,
      };
      break;
    }
    re.lastIndex = m.index + 1;
  }
  if (!achado) {
    // Só o nome ("Betim", "Contagem e BH"), quando a mensagem inteira é o lugar.
    const inicio = /^\s*/.exec(texto)![0].length;
    const lista = lerLista(texto, inicio, {
      fraca: true,
      artigo: false,
      cidade: false,
      uf,
    });
    if (
      lista &&
      /^[\s.,!?]*(?:tamb[eé]m|mesmo|agora|por favor)?[\s.,!?]*$/iu.test(
        texto.slice(lista.fim),
      )
    )
      achado = { lugares: lista.lugares, inicio: 0, fim: lista.fim };
  }
  if (!achado) return { lugares: [], resto: texto };
  return {
    lugares: achado.lugares,
    resto:
      `${texto.slice(0, achado.inicio).trimEnd()} ${texto.slice(achado.fim).replace(/^[\s,]+/, "")}`
        .replace(/\s+/g, " ")
        .trim(),
  };
}

export const BRASIL: LugarDaBusca = { nome: "Brasil", uf: null, ampla: true };
const nomeDoLugar = (l: LugarDaBusca) =>
  l.uf && !l.ampla ? `${l.nome} (${l.uf})` : l.nome;

// ---- pedido em partes -----------------------------------------------------------------------------

/** Vírgula de pausa da fala: "pneus, de carro" é "pneus de carro". */
export const semPausas = (t: string) =>
  t.replace(/\s*,\s*(?=(?:de|do|da|dos|das|para)\s)/gi, " ").trim();

/** O pedido completo, em uma frase: é o texto da busca e o que o modelo recebe como pedido reunido. */
export function descreverBusca(b: Busca, comLugar = true): string {
  return [
    b.quem,
    b.produto && `de ${b.produto}`,
    b.itens.length && `(${b.itens.join(", ")})`,
    b.finalidade,
    ...b.restricoes,
    comLugar && b.lugares.length && `em ${e(b.lugares.map(nomeDoLugar))}`,
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/ em Brasil$/, " no Brasil")
    .slice(0, 200);
}

/** Cita uma empresa do ecossistema: a resposta depende dos registros, não da internet. */
export function citaEmpresaPropria(texto: string) {
  const palavrasDoTexto = ` ${normalizar(texto).replace(/[.\-]/g, " ")} `;
  return Object.values(ECOSSISTEMA).some((p) =>
    p.apelidos.some((a) => palavrasDoTexto.includes(` ${a} `)),
  );
}

// ---- complementos ---------------------------------------------------------------------------------

/** Quem se procura para comprar: tipos gerais de fornecimento (não é lista de segmentos). */
export const FORNECIMENTO =
  /\b(distribuid|fornecedor|atacad(?!os?\b|as?\b)|fabrica|importador|revendedor|representante)\p{L}*/iu;
/** Palavras de conversa: com elas, uma enumeração não é lista de produtos. */
const FALA =
  /\b(sim|nao|ok|certo|obrigad\w*|valeu|tchau|oi|ola|bom|boa|otimo|legal|beleza|entendi|gost\w*|acho|foi|era|eu|voce|jardis|isso|tudo|me|tenho|tinha|estou|esta|vou|fui|dele|dela|deles|delas|\w{3,}(?:ei|ou|amos))\b/;
const INTRODUZ_ITENS =
  /^\s*(?:jardis[\s,]+)?(?:(?:seriam?|s[aã]o|[eé]|tipo|como|principalmente|por exemplo|no caso|de prefer[eê]ncia)[\s,]+)+/i;
const RABO_DE_LISTA =
  /[\s,]*(?:\b(?:e\s+)?(?:essas?|esse|esses|outras?|outros)\s+(?:tipos?\s+de\s+)?(?:coisas?|produtos?|itens)|\betc\.?|\bentre outros|\be afins)\s*[.!]*\s*$/i;

export function itensCitados(
  texto: string,
): { categoria: string | null; itens: string[] } | null {
  const introduzido = INTRODUZ_ITENS.test(texto);
  let t = texto.replace(INTRODUZ_ITENS, "").replace(/[\s.!]+$/, "");
  const semRabo = t.replace(RABO_DE_LISTA, "");
  const temRabo = semRabo !== t;
  t = semRabo.replace(/[\s,.]+$/, "");
  const m =
    /^(.+?)[\s,]+(?:como|tipo|tais como|por exemplo|principalmente)[\s,:]+(.+)$/i.exec(
      t,
    );
  const categoria = m ? m[1]!.replace(/[\s,]+$/, "") : null;
  const itens = (m ? m[2]! : t)
    .split(/\s*[,;]\s*|\s+(?:e|ou)\s+/i)
    .map((x) => x.trim())
    .filter(Boolean);
  const nominal = (x: string) =>
    x.split(/\s+/).length <= 4 && !FALA.test(normalizar(x));
  if (!itens.length || !itens.every(nominal)) return null;
  if (categoria && !nominal(categoria)) return null;
  // Um item só vale quando a frase o apresenta como resposta ("seria memória RAM").
  if (itens.length < 2 && !introduzido && !temRabo && !categoria) return null;
  return { categoria, itens: itens.slice(0, 8).map((x) => x.slice(0, 40)) };
}

/** "quero comprar placa-mãe para montar computadores": o que se quer comprar também é critério. */
export function itemComprado(texto: string) {
  const m = /\bcomprar\s+(.+?)\s+(?:para|pra)\s/i.exec(texto);
  return m ? itensCitados(`seria ${m[1]}`) : null;
}

export function finalidadeCitada(texto: string): string | null {
  const n = normalizar(texto);
  if (
    /\b(revenda|revender|revendo|para vender|pra vender|(?:para|pra) (?:a )?(?:minha |nossa )?(?:loja|comercio))\b/.test(
      n,
    )
  )
    return "para revenda";
  const proprio = /\b(uso|consumo) (proprio|interno|pessoal)\b/.exec(n);
  if (proprio)
    return `para ${proprio[1]} ${proprio[2] === "proprio" ? "próprio" : proprio[2]}`;
  const m =
    /\b(?:comprar|compra|usar|uso)\b[^,.;?!]{0,30}?\s(?:para|pra)\s+([^,.;?!]{3,50})/i.exec(
      texto,
    );
  if (!m || lugaresCitados(`para ${m[1]}`).lugares.length) return null;
  return `para ${m[1]!.trim()}`.slice(0, 60);
}

/** Com resultados, a oferta de ampliar é do modelo: só vale se a resposta perguntou mesmo. */
const perguntouSeAmplia = (resposta: string) =>
  /\b(ampli\w*|outras? cidades?|outras? regio\w*|regiao|brasil)\b[^?.]*\?/.test(
    dobrar(resposta.split("**Fontes")[0]!),
  );

/** Quantas respostas para trás uma busca continua em andamento (um "obrigado" no meio não a encerra). */
const RESPOSTAS_COM_BUSCA = 3;

/**
 * Busca em andamento, pelos metadados das últimas respostas (da mais nova para a mais antiga). Avisos de
 * conclusão de tarefas não são respostas; um pedido que virou tarefa encerra a busca da conversa.
 */
export function buscaEmAndamento(
  recentes: { papel: string; conteudo?: string; metadados: unknown }[],
): BuscaAnterior | undefined {
  const respostas = recentes
    .filter((m) => m.papel === "assistente")
    .map((m) => ({
      conteudo: m.conteudo ?? "",
      ...((m.metadados ?? {}) as Record<string, unknown>),
    }))
    .filter((m: Record<string, unknown>) => !(m.modo === "tarefa" && !m.motor))
    .slice(0, RESPOSTAS_COM_BUSCA);
  for (const [i, m] of respostas.entries() as Iterable<
    [number, Record<string, unknown>]
  >) {
    if (m.modo === "tarefa" || m.modo === "orquestrador") return undefined;
    const estado = esquemaEstado.safeParse(m.estadoConversa);
    // `null` gravado: o usuário mudou de assunto e o pedido foi encerrado.
    if (m.estadoConversa === null) return undefined;
    const p = m.pesquisa as
      | { busca?: unknown; ampliarPara?: unknown; confirmados?: unknown }
      | undefined;
    if (!p && !estado.success) continue;
    if (estado.success && estado.data.idade + i >= RESPOSTAS_COM_BUSCA)
      return undefined;
    const busca = esquemaBusca.safeParse(
      estado.success ? estado.data.busca : p?.busca,
    );
    // Pesquisa mais nova sobre outra coisa: a busca antiga não está mais em andamento.
    if (!busca.success) return undefined;
    const ampliar = esquemaLugar.safeParse(p?.ampliarPara);
    return {
      ...(estado.success && { ...estado.data, idade: estado.data.idade + i }),
      busca: busca.data,
      ...(i === 0 &&
        ampliar.success &&
        (p?.confirmados === 0 || perguntouSeAmplia(String(m.conteudo))) && {
          ampliarPara: ampliar.data,
        }),
    };
  }
  return undefined;
}

// ---- ampliação --------------------------------------------------------------------------------------

/** Para onde oferecer a ampliação: o estado da cidade ou, sem estado conhecido, o Brasil. */
export function ampliacaoSugerida(b: Busca): LugarDaBusca {
  const uf = b.lugares[0]?.uf;
  return uf && b.lugares.every((l) => l.uf === uf)
    ? { nome: NOME_UF[uf] ?? uf, uf, ampla: true }
    : BRASIL;
}

/** "Quer que eu procure em outras cidades de Minas Gerais?" */
export function perguntaDeAmpliacao(ampliar: LugarDaBusca) {
  return ampliar.nome === "Brasil"
    ? "Quer que eu procure no Brasil todo?"
    : `Quer que eu procure em outras cidades de ${ampliar.nome.replace(/^estado d[eo] /, "")}?`;
}

// ---- dados públicos (nome, endereço e telefone) ---------------------------------------------------

export const TELEFONE =
  /(?<!\d)(?:\+?55[\s.-]?)?\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}(?!\d)|(?<!\d)0800[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g;
export const ENDERECO =
  /\b(?:rua|r\.|avenida|av\.?|rodovia|rod\.?|alameda|travessa|pra[cç]a|estrada|via)\s+[\p{Lu}\d][^|·\n;]{5,110}/iu;
const digitos = (t: string) =>
  t.replace(/\D/g, "").replace(/^55(?=\d{10})/, "");

/** Telefones escritos na resposta que nenhuma fonte traz (o código avisa; nada é apagado). */
export function telefonesSemFonte(
  resposta: string,
  resultados: ResultadoPesquisa[],
): string[] {
  // Fonte por fonte: números vizinhos de fontes diferentes não se juntam num telefone que ninguém publicou.
  const nasFontes = resultados.flatMap((r) =>
    [r.titulo, r.descricao, r.local?.telefone ?? ""].map(digitos),
  );
  return [...new Set(resposta.match(TELEFONE) ?? [])].filter(
    (t) => !nasFontes.some((f) => f.includes(digitos(t))),
  );
}
