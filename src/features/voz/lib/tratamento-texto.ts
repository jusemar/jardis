// Tratamentos de texto da voz, ADAPTADOS do "Jarvis do Matheus"
// (https://github.com/matheustillimt-tech/jarvis, revisão 9736f3b, licença MIT,
//  Copyright (c) 2026 Matheus Tilli): funções `transcrever` (filtro de alucinações)
// e `limpar_para_fala`, reescritas em TypeScript. Ver docs/JARVIS-MATHEUS.md §6.

/** Frases que o Whisper costuma "ouvir" em silêncio ou ruído (legendas de vídeos). */
const ALUCINACOES = [
  /^legendas? (por|pela|de)\b/,
  /\bruberti\b/,
  /\bamara org\b/,
  /\bobrigad[oa] por assistir/,
  /\binscreva se\b/,
];

function normalizar(texto: string) {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

/** Limpa a transcrição; devolve "" quando for silêncio, ruído ou alucinação conhecida. */
export function filtrarTranscricao(texto: string) {
  const limpo = texto
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ") // [BLANK_AUDIO], (música)
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
  const normal = normalizar(limpo);
  if (
    normal.replace(/ /g, "").length < 2 ||
    ALUCINACOES.some((p) => p.test(normal))
  )
    return "";
  return limpo;
}

/**
 * Escritas que o modelo 2B às vezes mistura (cirílico, grego, árabe, hebraico, tailandês,
 * japonês, chinês, coreano). Detectadas para registro e removidas SÓ da fala.
 */
const ESCRITA_NAO_LATINA = /[Ͱ-ϿЀ-ӿ֐-ۿ฀-๿぀-ヿ㐀-鿿가-힯]+/g;

export function contemEscritaNaoLatina(texto: string) {
  ESCRITA_NAO_LATINA.lastIndex = 0;
  return ESCRITA_NAO_LATINA.test(texto);
}

/** Prepara um texto para a fala: sem markdown, links, listas ou outros alfabetos. */
export function limparParaFala(texto: string, limite = 5000) {
  return (
    texto
      .replace(ESCRITA_NAO_LATINA, " ")
      .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "")
      // Tabelas Markdown: a linha separadora (| :--- | --- |) não é falada; células viram pausas.
      .replace(/:?-{3,}:?/g, " ")
      .replace(/\s*\|[\s|]*/g, ", ")
      .replace(/^[\s,]+|[\s,]+$/gm, "")
      .replace(/[*_#`>~]/g, "")
      .replace(/^\s*(?:[-•+]|\d+[.)])\s+/gm, "")
      .split(/\s+/)
      .filter(Boolean)
      .join(" ")
      .slice(0, limite)
  );
}
