// Tratamento determinístico de texto em português do Brasil para o conhecimento do Jardis:
// normalização, tokenização (palavras irrelevantes + radical leve de plural), n-gramas e números.
// Puro (sem banco e sem rede): usado na resolução de entidades, no BM25 e na validação.

/** Minúsculas, sem acentos, só letras/dígitos/@/./-, espaços simples. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9@.\-\s]/g, " ")
    .replace(/(?<![a-z0-9])[.\-]|[.\-](?![a-z0-9])/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Palavras irrelevantes para busca e identidade (normalizadas, sem acento).
const PALAVRAS_IRRELEVANTES = new Set(
  (
    "a o as os um uma uns umas de do da dos das d em no na nos nas num numa por pelo pela pelos pelas para pra pro " +
    "com sem sob sobre entre ate apos ante contra desde e ou nem mas que se ja nao sim tambem so muito mais menos " +
    "ao aos à este esta estes estas esse essa esses essas isto isso aquilo aquele aquela aqueles aquelas " +
    "eu tu ele ela nos vos eles elas me te lhe lhes meu minha meus minhas seu sua seus suas nosso nossa nossos nossas " +
    "dele dela deles delas voce voces senhor senhora " +
    "ser sao era foi foram sera seria esta estao estava ter tem tinha teve havera ha haver fazer faz fez vai vao " +
    "qual quais quanto quantos quanta quantas como onde quando quem porque por que oque " +
    "jardis favor ola oi bom boa dia tarde noite obrigado obrigada ok certo entao agora hoje ainda " +
    "sabe saber diga diz dizer mostre mostra me fale fala lista liste informe informa consulte consulta pesquise " +
    "memoria lembra lembre registrado registrada cadastrado cadastrada algum alguma alguns algumas todo toda todos todas " +
    "cada qualquer outro outra outros outras mesmo mesma tal tais coisa coisas tipo"
  ).split(/\s+/),
);

/** Radical leve: reduz plurais comuns do português (kits→kit, fornecedores→fornecedor, transmissões→transmissao). */
export function radical(palavra: string): string {
  if (palavra.length <= 3 || /\d/.test(palavra)) return palavra;
  if (palavra.endsWith("oes") || palavra.endsWith("aes"))
    return palavra.slice(0, -3) + "ao";
  if (palavra.endsWith("ais")) return palavra.slice(0, -3) + "al";
  if (palavra.endsWith("eis") && palavra.length > 4)
    return palavra.slice(0, -3) + "el";
  if (palavra.endsWith("ois")) return palavra.slice(0, -3) + "ol";
  if (palavra.endsWith("ns")) return palavra.slice(0, -2) + "m";
  if (/(r|z)es$/.test(palavra)) return palavra.slice(0, -2);
  if (palavra.endsWith("s") && !palavra.endsWith("ss"))
    return palavra.slice(0, -1);
  return palavra;
}

/** Palavras normalizadas, com radical, sem as irrelevantes (base do BM25 e das chaves). */
export function tokenizar(texto: string): string[] {
  return normalizar(texto)
    .split(" ")
    .filter((p) => p && !PALAVRAS_IRRELEVANTES.has(p))
    .map(radical)
    .filter((p) => p.length > 1 || /\d/.test(p));
}

/**
 * Termos de BUSCA (BM25 e tsvector): os de `tokenizar` + as partes das palavras compostas com hífen
 * ("quartas-feiras" → também "quarta" e "feira"), para casar singular/plural e a forma curta. Regra
 * gramatical geral; as chaves de identidade continuam usando só `tokenizar`.
 */
export function termosDeBusca(texto: string): string[] {
  const saida: string[] = [];
  for (const t of tokenizar(texto)) {
    saida.push(t);
    if (!t.includes("-")) continue;
    for (const parte of t.split("-"))
      if (parte.length > 1 && !PALAVRAS_IRRELEVANTES.has(parte))
        saida.push(radical(parte));
  }
  return saida;
}

/** Nota de texto livre × pergunta: dois termos em comum OU metade dos termos de conteúdo da pergunta. */
export function cobreAPergunta(emComum: number, daPergunta: number) {
  return (
    emComum >= 2 || (emComum >= 1 && emComum / Math.max(daPergunta, 1) >= 0.5)
  );
}

/** Todas as palavras normalizadas (sem remover irrelevantes): base dos n-gramas de menção. */
export function palavras(texto: string): string[] {
  return normalizar(texto).split(" ").filter(Boolean);
}

/** N-gramas contíguos (1..max palavras) do texto normalizado, para casar nomes e apelidos exatos. */
export function ngramas(texto: string, max = 6): string[] {
  const p = palavras(texto);
  const saida = new Set<string>();
  for (let i = 0; i < p.length; i++)
    for (let n = 1; n <= max && i + n <= p.length; n++)
      saida.add(p.slice(i, i + n).join(" "));
  return [...saida];
}

const ARTIGOS_INICIAIS = /^(a|o|as|os|um|uma)\s+/;
const SUFIXOS_JURIDICOS = /\s+(ltda|me|epp|eireli|s a|sa|s\/a|cia)$/;

/** Nome de entidade limpo para exibição: sem artigo inicial, espaços simples, 1ª letra maiúscula. */
export function nomeLimpo(nome: string): string {
  const limpo = nome
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[AaOo]s?\s+(?=\p{Lu})/u, "")
    .replace(/[.,;:!?]+$/, "");
  return limpo.charAt(0).toUpperCase() + limpo.slice(1);
}

/**
 * Chave de identidade de uma entidade (dedup determinística):
 * - fornecedores/pessoas/empresas: nome normalizado sem artigo e sem sufixo jurídico;
 * - produtos e demais: conjunto ordenado de radicais (kits de transmissão para CG 160 = kit de transmissão CG 160).
 */
export function chaveEntidade(tipo: string, nome: string): string {
  if (
    tipo === "fornecedor" ||
    tipo === "contato" ||
    tipo === "pessoa" ||
    tipo === "cliente"
  ) {
    return normalizar(nome)
      .replace(ARTIGOS_INICIAIS, "")
      .replace(SUFIXOS_JURIDICOS, "")
      .trim();
  }
  return [...new Set(tokenizar(nome))].sort().join(" ");
}

// Números por extenso mais comuns em mensagens comerciais (prazos, quantidades, preços simples).
const UNIDADES: Record<string, number> = {
  zero: 0,
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
  cem: 100,
  cento: 100,
  duzentos: 200,
  duzentas: 200,
  trezentos: 300,
  quatrocentos: 400,
  quinhentos: 500,
  seiscentos: 600,
  setecentos: 700,
  oitocentos: 800,
  novecentos: 900,
  mil: 1000,
};

/**
 * Todos os números presentes no texto (algarismos no formato brasileiro e por extenso simples).
 * Usado para ANCORAR valores extraídos: um número que não aparece na mensagem é rejeitado.
 */
export function numerosNoTexto(texto: string): number[] {
  const saida = new Set<number>();
  // 1.234,56 · 1234,56 · 85 · 39.90 · 1.200
  for (const m of texto.matchAll(
    /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/g,
  )) {
    const bruto = m[0];
    let valor: number;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(bruto))
      valor = Number(bruto.replace(/\./g, "").replace(",", "."));
    else valor = Number(bruto.replace(",", "."));
    if (Number.isFinite(valor)) saida.add(valor);
    // "39.90" também pode ser lido como 3990 em outro formato: não adivinha; aceita só a leitura decimal.
  }
  // Por extenso: soma sequências ("vinte e cinco" = 25, "cento e vinte" = 120).
  const p = palavras(texto);
  let acumulado: number | null = null;
  for (const palavra of [...p, "."]) {
    const v = UNIDADES[palavra];
    if (v !== undefined) {
      acumulado = v === 1000 ? (acumulado ?? 1) * 1000 : (acumulado ?? 0) + v;
    } else if (palavra === "e" && acumulado !== null) {
      continue;
    } else if (acumulado !== null) {
      saida.add(acumulado);
      acumulado = null;
    }
  }
  return [...saida];
}

/** O valor numérico aparece na mensagem (com tolerância de centavos)? */
export function numeroAncorado(valor: number, texto: string): boolean {
  return numerosNoTexto(texto).some((n) => Math.abs(n - valor) < 0.005);
}

/** O nome aparece na mensagem? (normalizado; aceita plural/singular pelo radical das palavras) */
export function nomeAncorado(nome: string, texto: string): boolean {
  const alvo = normalizar(nome);
  if (!alvo) return false;
  const base = ` ${normalizar(texto)} `;
  if (base.includes(` ${alvo} `)) return true;
  // Todas as palavras significativas do nome presentes no texto (com radical): "kits de transmissão" ~ "kit de transmissao".
  const tokensNome = tokenizar(nome);
  if (!tokensNome.length) return false;
  const tokensTexto = new Set(tokenizar(texto));
  return tokensNome.every((t) => tokensTexto.has(t));
}

/** Formata dinheiro em reais (pt-BR). */
export function formatarReais(valor: number): string {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Data curta pt-BR no fuso de São Paulo. */
export function formatarData(data: Date): string {
  return data.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}
