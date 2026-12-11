// Competências determinísticas do especialista em sourcing (formação do agente 01, 2026-12-10).
// Puro (sem rede e sem banco): categoria da fonte, tipo de fornecedor COM evidência, verificação da
// localização, WhatsApp × telefone, endereço, identidade para eliminar duplicidades, prioridade de
// leitura e plano de consultas. Nada aqui é específico de um segmento.
import { normalizar } from "@/features/conhecimento/lib/texto";

import {
  type Achado,
  dominio,
  ehMarketplace,
  telefones,
} from "../extracao-pagina";
import { ehLocalidade, formaDeDiretorio, semLocalidade } from "./identidade";
import {
  type Interpretacao,
  type Localizacao,
  type TipoFornecedor,
  type TipoPedido,
} from "./interpretacao";

// ---------------------------------------------------------------------------------------------------
// Categoria da fonte (o que o resultado da busca É, antes de qualquer leitura).

export type CategoriaFonte =
  | "site"
  | "marketplace"
  | "rede_social"
  | "perfil_social"
  | "diretorio"
  | "ficha_empresa"
  /** Ficha de UMA empresa num diretório/guia: lida só no trecho da empresa. */
  | "ficha_diretorio"
  /** Empresa do bloco de resultados locais do buscador (mesma resposta da pesquisa). */
  | "local_empresa"
  | "conteudo";

const REDES =
  /(^|\.)(instagram|facebook|fb|tiktok|linkedin|youtube|twitter|x|pinterest|kwai|threads)\.com$/;
const DIRETORIOS =
  /(^|\.)(econodata|datastone|cnpj\.biz|casadosdados|empresaqui|cnpja|cnpj\.services|consultacnpj|solutudo|apontador|guiamais|telelistas|cylex|encontra[a-z]*|hagah|listamais|guiafacil|infobel|yelp|tripadvisor|reclameaqui|waze|maps\.google|google)\.(com|com\.br|net|biz)(\.br)?$/;
const PAGINA_DE_LISTA =
  /^(empresas?|lista|top \d+|as? \d+|os? \d+|\d+ melhores|melhores|ranking|guia|consulta)\b|\b(empresas de|atividade|cnae|comercio por atacado de|resultados? para)\b/;

/** Categoria do resultado: site próprio, marketplace, rede social (perfil ou post), diretório etc. */
export function categorizarFonte(
  url: string,
  tituloRes = "",
  resumo = "",
): CategoriaFonte {
  const d = dominio(url);
  if (ehMarketplace(url) || /(^|\.)olx\.com\.br$/.test(d)) return "marketplace";
  let caminho = "";
  try {
    caminho = new URL(url).pathname;
  } catch {
    /* url inválida: trata como site */
  }
  if (REDES.test(d)) {
    // Perfil (instagram.com/empresa/) identifica uma empresa; post/reel/vídeo não.
    return /^\/[^/]+\/?$/.test(caminho) &&
      !/^\/(p|reel|reels|watch|videos?|explore|share|groups?|events?)\b/.test(
        caminho,
      )
      ? "perfil_social"
      : "rede_social";
  }
  if (DIRETORIOS.test(d))
    return PAGINA_DE_LISTA.test(normalizar(tituloRes)) || !tituloRes
      ? "diretorio"
      : "ficha_empresa";
  const forma = formaDeDiretorio(url, tituloRes, resumo);
  if (forma === "lista") return "diretorio";
  if (forma === "ficha") return "ficha_diretorio";
  if (/\/(blog|noticias?|artigos?|post|posts|materia|news)\b/i.test(caminho))
    return "conteudo";
  return "site";
}

const DESCRITIVAS = new Set(
  "atacado atacadista distribuidora distribuidor distribuicao fabrica fabricante industria importadora importacao loja lojas online oficial site para empresas lojistas revenda revendedores servicos servico revisao conserto manutencao assistencia tecnica pecas acessorios compre comprar venda vendas promocao ofertas oferta frete gratis melhor melhores precos preco qualidade desde home inicio pagina principal contato sobre nos tabela no na de da do das dos e em com categoria invalida removida erro pagina encontrada arquivo resultados guia".split(
    " ",
  ),
);

/**
 * Escolhe, entre as partes de um título ("Nome | descrição", "descrição - Nome"), a que é o NOME da
 * empresa: aparece no início da página, tem palavras próprias (não só descritivas), combina com o
 * domínio e tem iniciais maiúsculas. Sem parte convincente: início da página ou domínio.
 */
export function escolherNome(p: {
  titulo: string;
  texto?: string;
  url: string;
  /** Localidades pedidas: nunca viram nome de empresa. */
  locais?: string[];
  /** Produto pedido: as palavras dele são descritivas, não nome (“Atacado de Motopeças”). */
  produto?: string;
}): string {
  return semLocalidade(semReticencias(escolherNomeBruto(p)), p.locais ?? []);
}

function escolherNomeBruto(p: {
  titulo: string;
  texto?: string;
  url: string;
  locais?: string[];
  produto?: string;
}): string {
  const d = dominio(p.url);
  const doProduto = new Set(
    normalizar(p.produto ?? "")
      .split(/[\s-]+/)
      .filter((w) => w.length > 2),
  );
  if (doProduto.size > 1) doProduto.add([...doProduto].join(""));
  const descritiva = (w: string) =>
    DESCRITIVAS.has(w) ||
    doProduto.has(w) ||
    doProduto.has(w.replace(/s$/, ""));
  const tokensDominio = normalizar(`${d} ${p.url}`.replace(/[-_./]/g, " "))
    .split(" ")
    .filter((x) => x.length >= 2);
  const inicio = normalizar((p.texto ?? "").slice(0, 300));
  const partes = p.titulo
    .replace(/\s*\(@[^)]+\)/g, "")
    .split(/\s[|•·–—:-]\s/)
    .map((x) =>
      x.replace(/\b(instagram|facebook|waze|linkedin|tiktok)\b.*$/i, "").trim(),
    )
    .filter((x) => x.length >= 2 && x.length <= 80)
    // Localidade não é empresa ("Automarcas Moto | Belo Horizonte MG" → nunca "Belo Horizonte MG").
    .filter((x) => !ehLocalidade(x, p.locais ?? []));
  const rotulos = d.split(".");
  let melhor: { nome: string; pontos: number } | null = null;
  for (const parte of partes) {
    const n = normalizar(parte);
    const palavras = n.split(" ").filter(Boolean);
    const proprias = palavras.filter((w) => !descritiva(w) && w.length > 1);
    let pontos = 0;
    if (!proprias.length) pontos -= 5;
    if (inicio && n.length >= 3 && inicio.includes(n)) pontos += 3;
    if (proprias.some((w) => w.length >= 2 && tokensDominio.includes(w)))
      pontos += 2;
    // Nome colado no domínio ("MP Moto Peças" → mpmotopecas.…).
    else if (
      palavras.join("").length >= 5 &&
      rotulos.some((r) => r.includes(palavras.join("")))
    )
      pontos += 2;
    pontos += Math.min(3, (parte.match(/(?:^|\s)\p{Lu}/gu) ?? []).length) * 0.5;
    if (palavras.length > 7) pontos -= 1;
    if (!melhor || pontos > melhor.pontos) melhor = { nome: parte, pontos };
  }
  if (melhor && melhor.pontos > 0) return melhor.nome;
  const abertura = /^([\p{L}][\p{L}0-9&'. ]{2,59}?)\s*(?:—|–|:|\s-\s|\.)/u.exec(
    (p.texto ?? "").trim(),
  )?.[1];
  if (
    abertura &&
    normalizar(abertura)
      .split(" ")
      .some((w) => !DESCRITIVAS.has(w))
  )
    return abertura.trim();
  return melhor && melhor.pontos > -5 ? melhor.nome : d;
}

/** Remove descrições coladas ao nome ("Rho Hospitalar — distribuidora" → "Rho Hospitalar"). */
export function limparNome(nome: string, locais: string[] = []): string {
  return semLocalidade(limparNomeBruto(nome), locais);
}

/** Remove reticências de títulos truncados pelo buscador ("NACIONAL DISTRIBUIDORA ..." → sem "..."). */
const semReticencias = (s: string) => s.replace(/\s*(\.{3}|…)\s*$/u, "").trim();

function limparNomeBruto(nome: string): string {
  const partes = nome
    .split(/\s[|•·–—-]\s/)
    .map((x) => x.trim())
    .filter(Boolean);
  const proprias = (x: string) =>
    normalizar(x)
      .split(" ")
      .some((w) => w.length > 1 && !DESCRITIVAS.has(w));
  const fica = partes.filter((x, i) => i === 0 || proprias(x));
  return (fica.length ? fica : partes).join(" — ").trim() || nome.trim();
}

/** Nome comercial a partir do título de um perfil ou ficha ("Seven Motopeças (@seven) • Instagram"). */
export function nomeDeFicha(
  tituloRes: string,
  url: string,
  locais: string[] = [],
  produto?: string,
): string | null {
  const t = escolherNome({ titulo: tituloRes, url, locais, produto });
  if (t && t !== dominio(url))
    return t.length >= 3 && t.length <= 80 ? t : null;
  // Waze/mapas sem título útil: o nome costuma vir no caminho ("…/delta-distribuidora-de-…").
  const slug = /([a-z0-9]+(?:-[a-z0-9]+){1,8})\/?(?:\?|$)/.exec(url)?.[1];
  const n = slug ? slug.replace(/-/g, " ") : "";
  return n.length >= 3 && n.length <= 80 ? n : null;
}

// ---------------------------------------------------------------------------------------------------
// Tipo de fornecedor com evidência.

const SINAIS: [TipoFornecedor, RegExp][] = [
  ["distribuidor", /\bdistribuid(?:or|ora|ores|oras)\b|\bdistribuicao\b/g],
  [
    "atacadista",
    /\batacad(?:o|ista|istas)\b|\bvendas? (?:exclusivas? )?(?:para|a) (?:lojistas|revendedores|revendas|empresas|cnpj)\b|\batend(?:emos|imento a|e) (?:lojistas|revendedores|revendas)\b|\bpara revenda\b|\bseja (?:um )?revendedor\b|\bcadastro de (?:lojistas?|revendedor(?:es)?|clientes? (?:empresariais|pessoa juridica|cnpj))\b|\bsomente para cnpj\b|\bpedido minimo\b|\bb2b\b/g,
  ],
  [
    "fabricante",
    /\bfabrica(?:nte|ntes|mos|cao)?\b|\bindustria\b|\bproducao propria\b/g,
  ],
  ["importador", /\bimporta(?:dora|dor|cao|mos)\b/g],
  [
    "representante",
    /\brepresenta(?:nte|cao|coes) comercia(?:l|is)\b|\brepresentacoes\b/g,
  ],
  [
    "prestador",
    /\boficina\b|\bmecanica\b|\bconserto\b|\bmanutencao\b|\brevisao\b|\binstalacao\b|\bmao de obra\b|\bagende (?:seu|sua|um|uma)\b|\bprestacao de servicos?\b/g,
  ],
  [
    "varejista",
    /\bloja (?:virtual|online|fisica)\b|\badicionar ao carrinho\b|\bcarrinho\b|\bcompre (?:agora|ja|online)\b|\bconcessionaria\b|\bconsumidor final\b|\bvarejo\b/g,
  ],
];

export type TipoClassificado = {
  tipo: TipoFornecedor | "indeterminado";
  origem: "identidade" | "conteudo" | "modelo" | "correcao" | "nenhuma";
  evidencias: Achado[];
  /** Pontuação por tipo (para auditoria e avaliação). */
  pontos: Partial<Record<TipoFornecedor, number>>;
};

function trechoNormalizado(textoN: string, i: number, n: number) {
  return textoN
    .slice(Math.max(0, i - 50), Math.min(textoN.length, i + n + 50))
    .trim();
}

/** Evidências distintas (a mesma palavra repetida não vale como evidência nova na entrega). */
function unicas(lista: Achado[]): Achado[] {
  const vistos = new Set<string>();
  return lista
    .filter((e) => {
      const k = normalizar(e.valor);
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    })
    .slice(0, 3);
}

/**
 * Tipo pelo que a empresa DIZ SER: sinais no nome/título/domínio (identidade, peso alto) e no conteúdo
 * da página e do resumo do buscador. Venda online não faz de um distribuidor um varejista: sinais de
 * atacado/distribuição na identidade prevalecem.
 */
export function classificarTipo(p: {
  identidade: string;
  conteudo: string;
}): TipoClassificado {
  const idN = normalizar(p.identidade.replace(/[-_.]/g, " "));
  const txN = normalizar(p.conteudo);
  const pontos: Partial<Record<TipoFornecedor, number>> = {};
  const evid: Partial<Record<TipoFornecedor, Achado[]>> = {};
  for (const [tipo, re] of SINAIS) {
    for (const m of idN.matchAll(re)) {
      pontos[tipo] = (pontos[tipo] ?? 0) + 3;
      (evid[tipo] ??= []).push({
        valor: m[0],
        trecho: `identificação: ${p.identidade.slice(0, 120)}`,
      });
    }
    let n = 0;
    for (const m of txN.matchAll(re)) {
      if (n++ >= 4) break;
      pontos[tipo] = (pontos[tipo] ?? 0) + 1;
      (evid[tipo] ??= []).push({
        valor: m[0],
        trecho: trechoNormalizado(txN, m.index!, m[0].length),
      });
    }
  }
  // Distribuidor e atacadista são a mesma família (revenda em volume): somam para o desempate.
  const familia = (pontos.distribuidor ?? 0) + (pontos.atacadista ?? 0);
  const pontosDecisao = { ...pontos };
  if (pontos.distribuidor && pontos.atacadista) {
    const lider =
      pontos.distribuidor >= pontos.atacadista ? "distribuidor" : "atacadista";
    pontosDecisao[lider] = familia;
    delete pontosDecisao[
      lider === "distribuidor" ? "atacadista" : "distribuidor"
    ];
    evid[lider] = [
      ...(evid[lider] ?? []),
      ...(evid[lider === "distribuidor" ? "atacadista" : "distribuidor"] ?? []),
    ];
  }
  const ordem = (
    Object.entries(pontosDecisao) as [TipoFornecedor, number][]
  ).sort((a, b) => b[1] - a[1]);
  const [primeiro, segundo] = ordem;
  // Identidade de atacado/distribuição/fábrica/importação prevalece sobre sinais de loja online.
  const b2b = (
    ["distribuidor", "atacadista", "fabricante", "importador"] as const
  ).find(
    (t) =>
      (pontos[t] ?? 0) >= 3 &&
      evid[t]!.some((e) => e.trecho.startsWith("identificação")),
  );
  if (b2b)
    return {
      tipo: b2b,
      origem: "identidade",
      evidencias: unicas(evid[b2b]!),
      pontos,
    };
  // Decide com 2+ sinais e vantagem sobre o segundo, ou com um único sinal sem concorrente.
  if (
    !primeiro ||
    (primeiro[1] < 2 && segundo) ||
    (segundo && primeiro[1] - segundo[1] < 1)
  )
    return { tipo: "indeterminado", origem: "nenhuma", evidencias: [], pontos };
  const origem = evid[primeiro[0]]!.some((e) =>
    e.trecho.startsWith("identificação"),
  )
    ? "identidade"
    : "conteudo";
  return {
    tipo: primeiro[0],
    origem,
    evidencias: unicas(evid[primeiro[0]]!),
    pontos,
  };
}

/** O tipo proposto pelo modelo só vale se houver ao menos um sinal desse tipo no texto (ancoragem). */
export function tipoAncorado(tipo: string, texto: string): Achado | null {
  const s = SINAIS.find(([t]) => t === tipo);
  if (!s) return null;
  const n = normalizar(texto);
  const m = new RegExp(s[1].source).exec(n);
  return m
    ? { valor: m[0], trecho: trechoNormalizado(n, m.index, m[0].length) }
    : null;
}

// ---------------------------------------------------------------------------------------------------
// Localização.

export type SituacaoLocal =
  "confirmada" | "mencionada" | "divergente" | "nao_confirmada" | "nao_pedida";

/**
 * Confere se a empresa está (ou atende) nas localizações pedidas. "confirmada": endereço/cidade-UF/URL
 * com a cidade; "mencionada": o nome da cidade aparece com inicial maiúscula (evita "contagem de…");
 * "divergente": há localização publicada e nenhuma é a pedida.
 */
export function verificarLocal(p: {
  pedidas: Localizacao[];
  locaisPublicados: string[];
  texto: string;
  url: string;
}): {
  situacao: SituacaoLocal;
  cidade: string | null;
  evidencia: string | null;
} {
  if (!p.pedidas.length || p.pedidas.every((l) => l.nome === "Brasil"))
    return {
      situacao: "nao_pedida",
      cidade: p.locaisPublicados[0] ?? null,
      evidencia: null,
    };
  const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  for (const l of p.pedidas) {
    const alvo = normalizar(l.nome);
    const pub = p.locaisPublicados.find((x) =>
      l.ampla && l.uf
        ? new RegExp(`\\b${l.uf}\\b`).test(x)
        : normalizar(x).startsWith(alvo),
    );
    if (pub) return { situacao: "confirmada", cidade: pub, evidencia: pub };
    if (!l.ampla && normalizar(p.url.replace(/[-_/]/g, " ")).includes(alvo))
      return {
        situacao: "confirmada",
        cidade: l.nome,
        evidencia: `endereço da página: ${p.url}`,
      };
  }
  for (const l of p.pedidas) {
    // Sem distinguir caixa ("CONTAGEM"), mas exigindo inicial maiúscula (evita "contagem do estoque").
    const re = new RegExp(
      `(?<![\\p{L}])${semAcento(l.nome).replace(/\s+/g, "\\s+")}(?![\\p{L}])`,
      "giu",
    );
    const m = [...semAcento(p.texto).matchAll(re)].find((x) =>
      /^[A-Z]/.test(x[0]),
    );
    if (m)
      return {
        situacao: "mencionada",
        cidade: l.nome,
        evidencia: p.texto
          .slice(Math.max(0, m.index - 60), m.index + m[0].length + 60)
          .replace(/\s+/g, " "),
      };
  }
  if (p.locaisPublicados.length)
    return {
      situacao: "divergente",
      cidade: p.locaisPublicados[0]!,
      evidencia: p.locaisPublicados.join("; "),
    };
  return { situacao: "nao_confirmada", cidade: null, evidencia: null };
}

// ---------------------------------------------------------------------------------------------------
// Contatos: WhatsApp separado do telefone; endereço.

/** Números com "WhatsApp"/"Zap"/"wa.me" logo antes (até 40 caracteres): só esses são WhatsApp. */
export function whatsapps(texto: string): Achado[] {
  const r: Achado[] = [];
  for (const m of texto.matchAll(
    /(whats\s?app|whats|zap|wpp|wa\.me\/|api\.whatsapp\.com\/send\?phone=)/gi,
  )) {
    const depois = texto.slice(
      m.index! + m[0].length,
      m.index! + m[0].length + 40,
    );
    const t = telefones(depois.replace(/^[^\d(+]*/, ""))[0];
    if (t)
      r.push({
        valor: t.valor,
        trecho: texto
          .slice(m.index!, m.index! + m[0].length + 40)
          .replace(/\s+/g, " ")
          .trim(),
      });
  }
  const vistos = new Set<string>();
  return r
    .filter((a) => (vistos.has(a.valor) ? false : (vistos.add(a.valor), true)))
    .slice(0, 2);
}

/** Endereços publicados ("Rua X, 123 - Bairro"). */
export function enderecos(texto: string): Achado[] {
  const r: Achado[] = [];
  const re =
    /\b(?:Rua|R\.|Avenida|Av\.|Rodovia|Rod\.|Alameda|Al\.|Pra[çc]a|Travessa|Estrada|BR-\d{3})\s+[^,\n;|]{2,60},?\s*(?:n[º°o.]?\s*)?\d{1,5}[^\n;|]{0,70}/g;
  for (const m of texto.matchAll(re)) {
    // O endereço termina onde começam telefone, WhatsApp ou e-mail.
    const v = m[0]
      .split(
        /\s*\b(?:tel(?:efone)?|fone|whats\s?app|zap|e-?mail|contato|cnpj)\b\.?:?/i,
      )[0]!
      .replace(/\s+/g, " ")
      .replace(/[\s.,-]+$/, "")
      .trim()
      .slice(0, 140);
    if (v.length < 8) continue;
    if (!r.some((x) => x.valor === v)) r.push({ valor: v, trecho: v });
  }
  return r.slice(0, 2);
}

// ---------------------------------------------------------------------------------------------------
// Identidade (duplicidades).

const GENERICAS = new Set(
  "ltda me epp eireli sa s a cia comercio comercial distribuidora distribuidor distribuicao atacado atacadista atacadao importadora importacao industria fabrica loja lojas grupo de da do das dos e the oficial br com".split(
    " ",
  ),
);

/** Núcleo do nome, sem palavras genéricas, do produto e da cidade ("Nacional Distribuidora de Motopeças Contagem" → "nacional"). */
export function nucleoDoNome(nome: string, extras: string[] = []): string {
  const fora = new Set([
    ...GENERICAS,
    ...extras.flatMap((e) => normalizar(e).split(" ")),
  ]);
  return normalizar(nome)
    .split(" ")
    .filter((p) => p.length > 1 && !fora.has(p))
    .join(" ");
}

// ---------------------------------------------------------------------------------------------------
// Plano de consultas e prioridade de leitura.

const TERMO_TIPO: Record<TipoPedido, [string, string]> = {
  fornecedor: ["fornecedor de", "distribuidora de"],
  distribuidor: ["distribuidora de", "atacado de"],
  atacadista: ["atacado de", "distribuidora de"],
  fabricante: ["fabricante de", "fábrica de"],
  importador: ["importadora de", "importação de"],
  varejista: ["loja de", "comprar"],
  prestador: ["empresa de", "serviço de"],
  representante: ["representante comercial de", "representação comercial"],
};

/** Consulta principal (uma por localização) ou complementar (outra formulação do mesmo tipo). */
export function consultaPara(
  i: Interpretacao,
  l: Localizacao | null,
  complementar = false,
): string {
  const termo = TERMO_TIPO[i.tipo][complementar ? 1 : 0];
  const restr = i.restricoes
    .filter((r) => !/^(que|com|sem)\b/i.test(r) && r.split(" ").length <= 3)
    .join(" ");
  const onde =
    l && l.nome !== "Brasil"
      ? ` ${l.nome}${l.uf && !l.ampla ? ` ${l.uf}` : ""}`
      : "";
  return `${termo} ${i.produto}${restr ? ` ${restr}` : ""}${onde}`
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Prioridade de leitura de um candidato: sinais do tipo pedido e da localização no título/resumo/
 * domínio, presença em várias consultas e site próprio. Sinal de outro tipo (oficina, loja) reduz.
 */
export function prioridadeDeLeitura(
  c: { titulo: string; url: string; resumo: string; vezes: number },
  i: Interpretacao,
): number {
  const alvo = normalizar(
    `${c.titulo} ${c.resumo} ${dominio(c.url).replace(/[-.]/g, " ")}`,
  );
  const t = classificarTipo({
    identidade: `${c.titulo} ${dominio(c.url)}`,
    conteudo: c.resumo,
  });
  let p = c.vezes;
  if (t.tipo !== "indeterminado") {
    const compat = compatPeso(i.tipo, t.tipo);
    p += compat;
  }
  if (i.localizacoes.some((l) => alvo.includes(normalizar(l.nome)))) p += 2;
  if (
    normalizar(i.produto)
      .split(" ")
      .some((w) => w.length > 3 && alvo.includes(w))
  )
    p += 1;
  return p;
}

function compatPeso(pedido: TipoPedido, achado: TipoFornecedor) {
  const b2b = [
    "fabricante",
    "distribuidor",
    "atacadista",
    "importador",
    "representante",
  ];
  if (pedido === achado) return 3;
  if (pedido === "fornecedor") return b2b.includes(achado) ? 2 : -1;
  if (b2b.includes(pedido) && b2b.includes(achado)) return 1;
  return -2;
}
