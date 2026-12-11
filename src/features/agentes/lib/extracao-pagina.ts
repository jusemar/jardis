// Extração DETERMINÍSTICA de informações comerciais do texto de uma página pública (Etapa 12.1).
// Tudo o que sai daqui existe literalmente no texto recebido: nada é completado pelo modelo.
// Puro (sem rede e sem banco): testável com textos fictícios.
import { normalizar, tokenizar } from "@/features/conhecimento/lib/texto";

const UF =
  "AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO";

export type Achado = { valor: string; trecho: string };

function trecho(texto: string, i: number, n: number) {
  return texto
    .slice(Math.max(0, i - 60), Math.min(texto.length, i + n + 60))
    .replace(/\s+/g, " ")
    .trim();
}

function unicos(achados: Achado[], max: number) {
  const vistos = new Set<string>();
  return achados
    .filter((a) => (vistos.has(a.valor) ? false : (vistos.add(a.valor), true)))
    .slice(0, max);
}

export function emails(texto: string): Achado[] {
  const r: Achado[] = [];
  for (const m of texto.matchAll(
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  )) {
    const v = m[0].toLowerCase().replace(/\.$/, "");
    if (
      /\.(png|jpe?g|gif|webp|svg)$/.test(v) ||
      /exemplo|example|sentry|wixpress/.test(v)
    )
      continue;
    r.push({ valor: v, trecho: trecho(texto, m.index!, m[0].length) });
  }
  return unicos(r, 4);
}

/** Telefones brasileiros: com DDD (fixo ou celular), com ou sem +55. */
export function telefones(texto: string): Achado[] {
  const r: Achado[] = [];
  const re =
    /(?<![\d/])(?:\+?55[\s.-]?)?\(?([1-9]{2})\)?[\s.-]?(9?\d{4})[\s.-]?(\d{4})(?![\d/])/g;
  for (const m of texto.matchAll(re)) {
    const [, ddd, a, b] = m;
    if (/^0+$/.test(a!) || (a!.length === 5 && !a!.startsWith("9"))) continue;
    r.push({
      valor: `(${ddd}) ${a}-${b}`,
      trecho: trecho(texto, m.index!, m[0].length),
    });
  }
  return unicos(r, 4);
}

export function cnpjs(texto: string): Achado[] {
  return unicos(
    [...texto.matchAll(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g)].map((m) => ({
      valor: m[0],
      trecho: trecho(texto, m.index!, m[0].length),
    })),
    2,
  );
}

/** Localização publicada: "Cidade - UF", "Cidade/UF" ou CEP. */
export function localizacoes(texto: string): Achado[] {
  const r: Achado[] = [];
  const re = new RegExp(
    `([A-ZÀ-Ú][a-zà-ú]+(?: (?:d[aeo]s? )?[A-ZÀ-Ú][a-zà-ú]+){0,3})\\s?(?:-|/|–)\\s?(${UF})\\b`,
    "g",
  );
  for (const m of texto.matchAll(re))
    r.push({
      valor: `${m[1]} - ${m[2]}`,
      trecho: trecho(texto, m.index!, m[0].length),
    });
  for (const m of texto.matchAll(/\bCEP:?\s?(\d{5}-?\d{3})\b/gi))
    r.push({
      valor: `CEP ${m[1]}`,
      trecho: trecho(texto, m.index!, m[0].length),
    });
  return unicos(r, 3);
}

/** Termos que identificam o produto procurado (sem palavras genéricas). */
export function termosDoProduto(produto: string): string[] {
  const genericos = new Set([
    "motocicleta",
    "moto",
    "para",
    "kit",
    "peca",
    "produto",
  ]);
  const t = tokenizar(produto).filter((x) => !genericos.has(x));
  return t.length ? t : tokenizar(produto);
}

/** A página menciona o produto? (pelo menos metade dos termos, no mínimo 1). */
export function mencionaProduto(texto: string, produto: string) {
  const termos = termosDoProduto(produto);
  const tokens = tokenizar(texto);
  const n = new Set(tokens);
  // Formas compostas e flexões gerais: "motopeças" = "moto peças" = "moto-peças"; singular/plural.
  for (let k = 0; k + 1 < tokens.length; k++)
    n.add(tokens[k]! + tokens[k + 1]!);
  for (const w of tokens) if (w.includes("-")) n.add(w.replace(/-/g, ""));
  const singular = (w: string) =>
    w.replace(/(oes|aes|ns|s)$/, (m) =>
      m === "ns" ? "m" : m === "s" ? "" : "ao",
    );
  for (const w of [...n]) n.add(singular(w));
  const compostos = tokenizar(produto).join("");
  const presente = (t: string) => n.has(t) || n.has(singular(t));
  const achados = termos.filter(presente).length;
  return (
    achados >= Math.max(1, Math.ceil(termos.length / 2)) ||
    (compostos.length >= 6 && presente(compostos))
  );
}

/**
 * Preços publicados PERTO de menções ao produto (janela de 160 caracteres com pelo menos dois termos do
 * produto): evita confundir com preços de outros itens da página. Preço anunciado ≠ cotação.
 */
export function precosDoProduto(texto: string, produto: string): Achado[] {
  const termos = termosDoProduto(produto);
  const r: Achado[] = [];
  for (const m of texto.matchAll(
    /R\$\s?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{2}))?/g,
  )) {
    const i = m.index!;
    const antes = texto.slice(Math.max(0, i - 160), i);
    // Valor de CONDIÇÃO (frete acima de, a partir de, parcela, desconto, mínimo), não preço do produto.
    if (
      /(acima de|a partir de|frete|minimo|mínimo|parcelas?( de)?|\d+\s?x( de)?|desconto( de)?|economi[sz]e|cashback|até)\s*$/i.test(
        antes.slice(-30),
      )
    )
      continue;
    // A menção ao produto precisa estar na MESMA frase (ou linha anterior) do preço.
    const frase = antes.split(/[.!?;](?=\s)/).at(-1) ?? "";
    const janela = normalizar(frase);
    const presentes = termos.filter((t) => janela.includes(t)).length;
    if (presentes < Math.min(2, termos.length)) continue;
    const valor = Number(`${m[1]!.replace(/\./g, "")}.${m[2] ?? "00"}`);
    if (!(valor > 0) || valor > 1_000_000) continue;
    r.push({
      valor: valor
        .toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
        .replace(/\s/g, " "),
      trecho: trecho(texto, i, m[0].length),
    });
  }
  return unicos(r, 5);
}

/** Frases com condições comerciais publicadas (frete, mínimo, atacado, pagamento, garantia, entrega). */
export function condicoes(texto: string): Achado[] {
  const r: Achado[] = [];
  const frases = texto.split(/(?<=[.!?])\s+|\s{2,}|\s[|•·]\s/);
  for (const f of frases) {
    const n = normalizar(f);
    if (f.length < 12 || f.length > 220) continue;
    if (
      /\b(frete|pedido minimo|compra minima|atacado|parcel|pix|a vista|boleto|desconto|garantia|prazo de entrega|envio|entrega)\b/.test(
        n,
      )
    )
      r.push({ valor: f.replace(/\s+/g, " ").trim(), trecho: f.trim() });
  }
  return unicos(r, 4);
}

/** Domínio registrável aproximado (sem "www."), para identificar o mesmo fornecedor em várias páginas. */
export function dominio(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return url;
  }
}

// Marketplaces reúnem vendedores terceiros: são fonte de preços publicados por terceiros, não "um
// fornecedor". Classificação da QUALIDADE da fonte (não decide o que o agente aprende).
const MARKETPLACES =
  /(^|\.)(mercadolivre|mercadolibre|shopee|amazon|magazineluiza|magalu|americanas|aliexpress|olx|casasbahia|carrefour|submarino|shein|temu|kabum|netshoes|madeiramadeira)\.com(\.br)?$/;
export function ehMarketplace(url: string) {
  return MARKETPLACES.test(dominio(url));
}

/** Nome comercial candidato a partir do título da página (a parte que não descreve o produto). */
export function nomePeloTitulo(titulo: string, produto: string, url: string) {
  const partes = titulo
    .split(/\s[|\-–—:]\s/)
    .map((p) => p.trim())
    .filter(Boolean);
  const semProduto = partes.filter((p) => !mencionaProduto(p, produto));
  const nome = semProduto.at(-1) ?? "";
  return nome.length >= 3 && nome.length <= 60 ? nome : dominio(url);
}

/** O texto contém o nome (normalizado)? Ancoragem: o modelo só pode PROPOR o que está na página. */
export function ancorado(nome: string, ...textos: string[]) {
  const n = normalizar(nome);
  return n.length >= 3 && textos.some((t) => normalizar(t).includes(n));
}
