// Interpretação GEOGRÁFICA profissional do pedido (ficha 1.3.0, 2026-12-10). Puro, sem rede: usa a base
// oficial de municípios do IBGE versionada em `dados/municipios-ibge.ts`. Regras gerais (nenhuma por
// cidade ou segmento):
//   - expressões introdutórias ("nas cidades de", "no município de", "em", "na região de") não são lugar;
//   - conjunções e vírgulas separam lugares; preposições soltas no início de um trecho são removidas;
//   - classifica cada trecho: município (IBGE), estado (UF ou nome), país, região, bairro ou desconhecido;
//   - um ESTADO citado junto de cidades desse estado as qualifica ("Belo Horizonte e Contagem, em Minas
//     Gerais") e não vira uma localização independente;
//   - município homônimo: o estado vem do contexto (estado citado ou outras cidades do pedido); sem
//     contexto, pesquisa sem estado e declara a premissa;
//   - trecho desconhecido formado por dois lugares conhecidos unidos por "de/da/do" ("Belo Horizonte de
//     Contagem", erro típico de transcrição da conjunção "e") ou muito parecido com um município (erro de
//     grafia) → pede ESCLARECIMENTO antes de qualquer consulta (nada é consumido);
//   - outros lugares desconhecidos (exterior, bairro, região informal) são pesquisados como escritos,
//     com a premissa declarada — pesquisas estaduais, nacionais e internacionais continuam possíveis.
import { normalizar } from "@/features/conhecimento/lib/texto";

import { MUNICIPIOS_IBGE } from "./dados/municipios-ibge";

export type Lugar = {
  /** Nome como deve aparecer nas consultas e na verificação (oficial do IBGE quando for município). */
  nome: string;
  uf: string | null;
  /** true quando é estado, país ou região (verificação pela UF, não pela cidade). */
  ampla: boolean;
};

export type TipoLugar =
  "municipio" | "estado" | "pais" | "regiao" | "bairro" | "desconhecido";

export const UFS =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(
    " ",
  );

/** Nomes dos estados. "São Paulo" e "Rio de Janeiro" ficam de fora: sozinhos, são as cidades. */
export const NOME_UF: Record<string, string> = {
  acre: "AC",
  alagoas: "AL",
  amapa: "AP",
  amazonas: "AM",
  bahia: "BA",
  ceara: "CE",
  "distrito federal": "DF",
  "espirito santo": "ES",
  goias: "GO",
  maranhao: "MA",
  "mato grosso": "MT",
  "mato grosso do sul": "MS",
  "minas gerais": "MG",
  para: "PA",
  paraiba: "PB",
  parana: "PR",
  pernambuco: "PE",
  piaui: "PI",
  "rio grande do norte": "RN",
  "rio grande do sul": "RS",
  rondonia: "RO",
  roraima: "RR",
  "santa catarina": "SC",
  sergipe: "SE",
  tocantins: "TO",
  // Só com "estado de/do": "estado de São Paulo", "estado do Rio de Janeiro".
};
const NOME_UF_COM_ESTADO: Record<string, string> = {
  ...NOME_UF,
  "sao paulo": "SP",
  "rio de janeiro": "RJ",
};

/** Abreviações usuais de capitais (conhecimento geral, não de um segmento). */
export const APELIDOS_CIDADE: Record<string, { nome: string; uf: string }> = {
  bh: { nome: "Belo Horizonte", uf: "MG" },
  beaga: { nome: "Belo Horizonte", uf: "MG" },
  poa: { nome: "Porto Alegre", uf: "RS" },
  sampa: { nome: "São Paulo", uf: "SP" },
  bsb: { nome: "Brasília", uf: "DF" },
  floripa: { nome: "Florianópolis", uf: "SC" },
  cwb: { nome: "Curitiba", uf: "PR" },
  rj: { nome: "Rio de Janeiro", uf: "RJ" },
  rio: { nome: "Rio de Janeiro", uf: "RJ" },
  ssa: { nome: "Salvador", uf: "BA" },
};

/** Países citados com frequência em compras (para pesquisas internacionais; não é lista fechada). */
const PAISES =
  /^(argentina|paraguai|uruguai|chile|bolivia|peru|colombia|mexico|estados unidos|eua|canada|china|japao|coreia do sul|taiwan|india|vietna|tailandia|indonesia|turquia|portugal|espanha|italia|franca|alemanha|holanda|paises baixos|belgica|reino unido|inglaterra|suica|polonia)$/;

// ---- índice do IBGE (construído uma vez, em memória) ---------------------------------------------

type Municipio = { nome: string; uf: string };
let indice: Map<string, Municipio[]> | null = null;

function indiceIbge() {
  if (indice) return indice;
  indice = new Map();
  for (const [uf, nomes] of Object.entries(MUNICIPIOS_IBGE))
    for (const nome of nomes.split("|")) {
      const k = chave(nome);
      const l = indice.get(k) ?? [];
      l.push({ nome, uf });
      indice.set(k, l);
    }
  return indice;
}

/** Chave de comparação: sem acentos, minúsculas, hífen/apóstrofo como espaço. */
function chave(s: string) {
  return normalizar(s.replace(/[-'’]/g, " ")).replace(/\s+/g, " ").trim();
}

/** Municípios do IBGE com esse nome (vários quando homônimo). */
export function municipiosChamados(nome: string): Municipio[] {
  return indiceIbge().get(chave(nome)) ?? [];
}

export function distancia(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let ant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const at = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j++) {
      at[j] = Math.min(
        ant[j]! + 1,
        at[j - 1]! + 1,
        ant[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      menor = Math.min(menor, at[j]!);
    }
    if (menor > max) return max + 1;
    ant = at;
  }
  return ant[b.length]!;
}

/** Município de grafia muito parecida (erro de digitação/transcrição), quando houver UM só candidato. */
export function municipioParecido(nome: string): Municipio | null {
  const k = chave(nome);
  if (k.length < 5) return null;
  const max = k.length >= 9 ? 2 : 1;
  const achados = new Map<string, Municipio>();
  for (const [kk, l] of indiceIbge())
    if (kk[0] === k[0] && distancia(k, kk, max) <= max)
      for (const m of l) achados.set(`${m.nome}|${m.uf}`, m);
  const nomes = new Set([...achados.values()].map((m) => m.nome));
  return nomes.size === 1 ? [...achados.values()][0]! : null;
}

// ---- trechos -------------------------------------------------------------------------------------

const INTRODUCAO =
  /^(?:(?:em|no|na|nos|nas|para|pra)\s+)?(?:(?:as|os|a|o)\s+)?(?:cidades?|munic[ií]pios?|localidades?|pra[çc]as?)\s+(?:de|do|da)\s+/i;
const PREPOSICAO_INICIAL =
  /^(?:e|em|no|na|nos|nas|o|a|os|as|de|do|da|dos|das|para|pra|tamb[eé]m)\s+/i;

// Palavras que NÃO são lugar (ex.: "em geral", "em promoção", "no atacado").
const NAO_LUGAR =
  /^(geral|promocao|oferta|ofertas|estoque|grande quantidade|grandes|pequena|pequenas|quantidade|atacado|varejo|especial|destaque|alta|falta|uso|bom|boa|conta|dia|tempo|casa|seguida|breve|qualquer|todo|toda|cada|meio|torno|frente|vez|caso|vista|cor|cores|tamanho|tamanhos|modelo|modelos|formato|versao|material|embalagem|caixa|caixas|unidade|unidades|lote|lotes|interior)\b/;

/** Expressão comum que não é lugar ("em breve", "em geral"). */
export const naoEhLugar = (s: string) => NAO_LUGAR.test(normalizar(s));

export type TrechoClassificado = {
  bruto: string;
  tipo: TipoLugar;
  lugar: Lugar | null;
  /** Municípios possíveis (homônimos) quando a UF não veio no trecho. */
  candidatos?: Municipio[];
  apelido?: boolean;
};

function titulo(s: string) {
  return s
    .split(/\s+/)
    .map((p, i) =>
      i > 0 && /^(de|da|do|das|dos|e)$/i.test(p)
        ? p.toLowerCase()
        : p.charAt(0).toUpperCase() + p.slice(1),
    )
    .join(" ");
}

function limparTrecho(s: string) {
  let t = s.replace(/[.!?]+$/, "").trim();
  t = t.replace(INTRODUCAO, "");
  for (let n = 0; n < 3 && PREPOSICAO_INICIAL.test(t); n++)
    t = t.replace(PREPOSICAO_INICIAL, "");
  return t.trim();
}

/** Classifica UM trecho já separado. null = não é lugar (o trecho volta a ser parte do produto). */
export function classificarTrecho(bruto: string): TrechoClassificado | null {
  const s = limparTrecho(bruto);
  if (!s || /\d/.test(s) || s.length > 60) return null;
  const n = normalizar(s);
  if (NAO_LUGAR.test(n) || /\b(que|com|sem|ou)\b/.test(n)) return null;
  if (/^(brasil|todo o brasil|todo brasil|territorio nacional|pais)$/.test(n))
    return {
      bruto,
      tipo: "pais",
      lugar: { nome: "Brasil", uf: null, ampla: true },
    };
  if (PAISES.test(n))
    return {
      bruto,
      tipo: "pais",
      lugar: { nome: titulo(s), uf: null, ampla: true },
    };
  const apelido = APELIDOS_CIDADE[n];
  if (apelido)
    return {
      bruto,
      tipo: "municipio",
      lugar: { ...apelido, ampla: false },
      apelido: true,
    };
  if (s.length === 2 && UFS.includes(s.toUpperCase()))
    return {
      bruto,
      tipo: "estado",
      lugar: { nome: s.toUpperCase(), uf: s.toUpperCase(), ampla: true },
    };
  const semEstado = n.replace(/^estado d[eo] /, "");
  const uf =
    semEstado !== n ? NOME_UF_COM_ESTADO[semEstado] : NOME_UF[semEstado];
  if (uf && semEstado !== "para")
    return {
      bruto,
      tipo: "estado",
      lugar: {
        nome: titulo(s.replace(/^estado\s+d[eo]\s+/i, "")),
        uf,
        ampla: true,
      },
    };
  // Regiões: "região metropolitana de X", "Grande X", "região sul", "zona norte de X", "interior de SP".
  const regiao =
    /^(?:regi[aã]o\s+metropolitana\s+d[eoa]\s+|grande\s+|regi[aã]o\s+d[eoa]\s+)(.+)$/i.exec(
      s,
    );
  if (
    regiao ||
    /^regi[aã]o\s+(norte|nordeste|sul|sudeste|centro[- ]oeste)$/i.test(s)
  ) {
    const base = regiao ? classificarTrecho(regiao[1]!) : null;
    return {
      bruto,
      tipo: "regiao",
      lugar: {
        nome: titulo(s),
        uf: base?.lugar?.uf ?? base?.candidatos?.[0]?.uf ?? null,
        ampla: true,
      },
    };
  }
  if (/^bairro\s+/i.test(s))
    return {
      bruto,
      tipo: "bairro",
      lugar: {
        nome: titulo(s.replace(/^bairro\s+/i, "")),
        uf: null,
        ampla: false,
      },
    };
  const comUf = /^(.+?)\s*(?:-|\/|,)\s*([A-Za-z]{2})$/.exec(s);
  if (comUf && UFS.includes(comUf[2]!.toUpperCase())) {
    const ufc = comUf[2]!.toUpperCase();
    const ms = municipiosChamados(comUf[1]!);
    const oficial = ms.find((m) => m.uf === ufc);
    return {
      bruto,
      tipo: oficial || !ms.length ? "municipio" : "desconhecido",
      lugar: {
        nome: oficial?.nome ?? titulo(comUf[1]!.trim()),
        uf: ufc,
        ampla: false,
      },
    };
  }
  if (!/^[\p{L}'’ -]+$/u.test(s) || s.split(/\s+/).length > 6) return null;
  const ms = municipiosChamados(s);
  if (ms.length)
    return {
      bruto,
      tipo: "municipio",
      lugar: {
        nome: ms[0]!.nome,
        uf: ms.length === 1 ? ms[0]!.uf : null,
        ampla: false,
      },
      candidatos: ms,
    };
  return {
    bruto,
    tipo: "desconhecido",
    lugar: { nome: titulo(s), uf: null, ampla: false },
  };
}

/** "Belo Horizonte de Contagem": dois lugares conhecidos unidos por de/da/do (provável "e" mal ouvido). */
function lugaresUnidos(s: string): string[] | null {
  const partes = limparTrecho(s).split(/\s+(?:de|da|do|dos|das)\s+/i);
  for (let i = 1; i < partes.length; i++) {
    const a = partes.slice(0, i).join(" de ");
    const b = partes.slice(i).join(" de ");
    const ca = classificarTrecho(a);
    const cb = classificarTrecho(b);
    const conhecido = (c: TrechoClassificado | null) =>
      c && (c.tipo === "municipio" || c.tipo === "estado");
    if (conhecido(ca) && conhecido(cb))
      return [ca!.lugar!.nome, cb!.lugar!.nome];
  }
  return null;
}

export type ResultadoLugares = {
  lugares: Lugar[];
  premissas: string[];
  /** Ambiguidade que compromete o resultado: perguntar ANTES de pesquisar (nada é consumido). */
  esclarecimento?: {
    pergunta: string;
    trechoOriginal: string;
    sugestao: string;
  };
};

/**
 * Interpreta a parte de LUGAR do pedido ("nas cidades de BH e Contagem, em Minas Gerais"). Devolve null
 * quando o trecho não é lugar (ex.: "em geral").
 */
export function interpretarLugares(trecho: string): ResultadoLugares | null {
  const semIntro = trecho.trim().replace(INTRODUCAO, "");
  const brutos = semIntro
    .split(/\s*[,;]\s*|\s+e\s+|\s+ou\s+/i)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!brutos.length) return null;
  const itens: TrechoClassificado[] = [];
  for (const b of brutos) {
    const c = classificarTrecho(b);
    if (!c) return null;
    itens.push(c);
  }
  const premissas: string[] = [];

  // País estrangeiro depois de uma cidade ("Buenos Aires, Argentina"): a cidade é daquele país.
  for (let k = 1; k < itens.length; k++) {
    const pais = itens[k]!;
    const ant = itens[k - 1]!;
    if (
      pais.tipo === "pais" &&
      pais.lugar!.nome !== "Brasil" &&
      (ant.tipo === "municipio" || ant.tipo === "desconhecido")
    ) {
      ant.tipo = "desconhecido";
      ant.lugar = {
        nome: `${titulo(limparTrecho(ant.bruto))}, ${pais.lugar!.nome}`,
        uf: null,
        ampla: false,
      };
      ant.candidatos = undefined;
      itens.splice(k, 1);
      k--;
      premissas.push(`${ant.lugar.nome}: localidade fora do Brasil.`);
    }
  }

  // Ambiguidade relevante: dois lugares colados por preposição, ou grafia quase igual a um município.
  for (const it of itens.filter(
    (x) => x.tipo === "desconhecido" && !/, /.test(x.lugar!.nome),
  )) {
    const unidos = lugaresUnidos(it.bruto);
    if (unidos) {
      const sugestao = unidos.join(" e ");
      return {
        lugares: [],
        premissas,
        esclarecimento: {
          pergunta: `Você quis dizer ${sugestao}? “${limparTrecho(it.bruto)}” não é um município do IBGE.`,
          trechoOriginal: limparTrecho(it.bruto),
          sugestao,
        },
      };
    }
    if (!it.lugar!.uf) {
      const p = municipioParecido(it.lugar!.nome);
      if (p)
        return {
          lugares: [],
          premissas,
          esclarecimento: {
            pergunta: `Você quis dizer ${p.nome} (${p.uf})? “${it.lugar!.nome}” não é um município do IBGE.`,
            trechoOriginal: limparTrecho(it.bruto),
            sugestao: `${p.nome} - ${p.uf}`,
          },
        };
    }
  }

  // Estado citado junto de cidades desse estado: qualifica as cidades (não é outra localização).
  const municipios = itens.filter((x) => x.tipo === "municipio");
  const estados = itens.filter((x) => x.tipo === "estado");
  const qualificadores = new Set<TrechoClassificado>();
  for (const e of estados) {
    const doEstado = municipios.filter(
      (m) =>
        m.lugar!.uf === e.lugar!.uf ||
        (!m.lugar!.uf && m.candidatos?.some((c) => c.uf === e.lugar!.uf)),
    );
    if (!doEstado.length) continue;
    qualificadores.add(e);
    for (const m of doEstado) {
      const oficial = m.candidatos?.find((c) => c.uf === e.lugar!.uf);
      m.lugar = {
        nome: oficial?.nome ?? m.lugar!.nome,
        uf: e.lugar!.uf,
        ampla: false,
      };
    }
    premissas.push(
      `${e.lugar!.nome} entendido como o estado de ${doEstado.map((m) => m.lugar!.nome).join(" e ")}, não como outra localização.`,
    );
  }

  // Homônimos sem estado: o estado das OUTRAS cidades do pedido decide; senão, pesquisa sem estado.
  const ufsConhecidas = new Set(
    municipios.filter((m) => m.lugar!.uf).map((m) => m.lugar!.uf!),
  );
  for (const m of municipios.filter((x) => !x.lugar!.uf)) {
    const doContexto = m.candidatos!.filter((c) => ufsConhecidas.has(c.uf));
    if (doContexto.length === 1) {
      m.lugar = {
        nome: doContexto[0]!.nome,
        uf: doContexto[0]!.uf,
        ampla: false,
      };
      premissas.push(
        `${m.lugar.nome} existe em ${m.candidatos!.length} estados; considerei ${m.lugar.uf}, o estado das outras cidades citadas.`,
      );
    } else
      premissas.push(
        `${m.lugar!.nome} existe em ${m.candidatos!.length} estados (${[...new Set(m.candidatos!.map((c) => c.uf))].join(", ")}); pesquisei sem filtrar o estado — diga o estado para restringir.`,
      );
  }

  for (const it of itens) {
    if (it.apelido)
      premissas.push(
        `“${limparTrecho(it.bruto)}” entendido como ${it.lugar!.nome} (${it.lugar!.uf}).`,
      );
    if (it.tipo === "desconhecido" && !/, /.test(it.lugar!.nome))
      premissas.push(
        `“${it.lugar!.nome}” não consta na base de municípios do IBGE: pesquisei como escrito (pode ser bairro, região ou lugar fora do Brasil).`,
      );
    if (it.tipo === "bairro")
      premissas.push(`“${it.lugar!.nome}” entendido como bairro.`);
  }

  const lugares: Lugar[] = [];
  for (const it of itens) {
    if (qualificadores.has(it)) continue;
    const l = it.lugar!;
    if (
      !lugares.some(
        (x) => normalizar(x.nome) === normalizar(l.nome) && x.uf === l.uf,
      )
    )
      lugares.push(l);
  }
  return { lugares, premissas };
}
