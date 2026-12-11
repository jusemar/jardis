// Identidade empresarial e coerência dos dados (ficha 1.1.0, 2026-12-10). Puro (sem rede e sem banco).
// Corrige falhas comprovadas na tarefa real d4fbc351: nome de localidade apresentado como empresa,
// dados de várias empresas de uma página de diretório misturados num único fornecedor, telefone de
// outro estado aceito sem ressalva, ficha de diretório tratada como site próprio. Nada é por segmento.
import { normalizar } from "@/features/conhecimento/lib/texto";

import { dominio } from "../extracao-pagina";

const UFS = new Set(
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(
    " ",
  ),
);

/** Remove acentos e caixa mantendo o comprimento (para mapear posições no texto original). */
export const dobrar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().normalize("NFC");

// ---------------------------------------------------------------------------------------------------
// Localidade × nome de empresa.

const PALAVRA_CIDADE = String.raw`\p{Lu}[\p{L}'’]+`;
const CIDADE = String.raw`${PALAVRA_CIDADE}(?:\s+(?:d[aeo]s?\s+)?${PALAVRA_CIDADE}){0,3}`;

/**
 * O texto é só uma localidade ("Belo Horizonte, MG", "Contagem MG", "Curitiba/PR", "Brasil")?
 * Critério geral: uma localidade pedida, ou palavras com inicial maiúscula seguidas de UF.
 */
export function ehLocalidade(
  texto: string,
  locaisPedidos: string[] = [],
): boolean {
  const t = texto.trim().replace(/[.;:]+$/, "");
  if (!t) return false;
  const n = normalizar(t)
    .replace(/\b(brasil|brazil)\b/g, "")
    .trim();
  if (!n) return true;
  const semUf = normalizar(
    t.replace(new RegExp(`[\\s,/–-]+(?:${[...UFS].join("|")})$`), ""),
  );
  if (locaisPedidos.some((l) => normalizar(l) === n || normalizar(l) === semUf))
    return true;
  if (UFS.has(t.toUpperCase()) && t.length === 2) return true;
  return new RegExp(
    `^${CIDADE}\\s*(?:,|/|-|–)?\\s*(?:${[...UFS].join("|")})$`,
    "u",
  ).test(t);
}

/**
 * Remove a localidade colada ao nome ("MG Moto Peças em Contagem-MG" → "MG Moto Peças";
 * "Tiradentes Moto Peças | Contagem MG" → "Tiradentes Moto Peças"). Só remove quando a parte final é
 * reconhecidamente uma localidade (pedida ou com UF).
 */
export function semLocalidade(
  nome: string,
  locaisPedidos: string[] = [],
): string {
  let r = nome.trim();
  for (let i = 0; i < 2; i++) {
    const m = new RegExp(
      `^(.{3,}?)\\s*(?:\\bem\\b|\\bno\\b|\\bna\\b|[|·•,/–—-])\\s*(${CIDADE}(?:\\s*(?:,|/|-|–)?\\s*[A-Z]{2})?)\\s*$`,
      "u",
    ).exec(r);
    if (!m || !ehLocalidade(m[2]!, locaisPedidos)) break;
    r = m[1]!.replace(/[\s|·•,/–—-]+$/, "").trim();
  }
  return r.length >= 2 ? r : nome.trim();
}

// ---------------------------------------------------------------------------------------------------
// Diretórios: ficha de UMA empresa × lista de VÁRIAS empresas.

const DOMINIO_DIRETORIO =
  /(guia|lista|catalogo|empresas|cnpj|diretorio|amarelas|comercios?no|negocios|onde|encontra|cylex|apontador|solutudo|telelistas|infobel|hagah|maptons|mapa|empresaqui|econodata|datastone)/;
const CAMINHO_FICHA =
  /\/(empresas?|sobre|perfil|local|estabelecimento|anunciante|negocio|p)\/|\/\d{4,}(?:[/-]|$)|-\d{5,}(?:[/?]|$)/;
const SINAL_LISTA =
  /\b\d+\s+(empresas|enderecos|lojas|resultados|estabelecimentos|fornecedores|opcoes)\b|^arquivo de\b|\b(pagina|page)\s*\d+\b|\/categoria\//;

export type FormaDiretorio = "ficha" | "lista" | null;

/**
 * A fonte é um diretório/guia? E, sendo, é a ficha de UMA empresa ou uma lista de várias? Critérios
 * gerais de domínio, caminho e título; listas nunca viram um fornecedor único.
 */
export function formaDeDiretorio(
  url: string,
  titulo: string,
  resumo = "",
): FormaDiretorio {
  const d = dominio(url);
  let caminho = "";
  try {
    caminho = new URL(url).pathname.toLowerCase();
  } catch {
    return null;
  }
  const tn = normalizar(titulo);
  // Lista de várias empresas (inclusive "onde comprar" de fabricantes): nunca um fornecedor único.
  if (
    /^arquivo de\b|\b\d+\s+(empresas|enderecos|lojas|estabelecimentos|fornecedores)\b/.test(
      tn,
    ) ||
    /\/(page|pagina)\/?\d+/.test(caminho)
  )
    return "lista";
  const ehDiretorio =
    DOMINIO_DIRETORIO.test(d.replace(/\.(com|net|org|br|biz)/g, "")) ||
    /\/(empresas|guia|diretorio)\//.test(caminho);
  if (!ehDiretorio) return null;
  if (
    SINAL_LISTA.test(`${tn} ${normalizar(resumo).slice(0, 120)}`) ||
    SINAL_LISTA.test(caminho)
  )
    return "lista";
  if (CAMINHO_FICHA.test(caminho)) return "ficha";
  return "lista";
}

/**
 * Trecho da página que pertence à empresa (a partir da primeira menção ao nome): evita misturar os
 * contatos de outras empresas listadas na mesma página (barras laterais, "veja também").
 */
export function blocoDaEmpresa(
  texto: string,
  nome: string,
  tamanho = 1400,
): string {
  const alvo = dobrar(nome).replace(/\s+/g, " ").trim();
  const t = dobrar(texto);
  let i = alvo.length >= 3 ? t.indexOf(alvo) : -1;
  if (i < 0) {
    // Sem o nome inteiro: a palavra mais longa do nome (≥ 4 letras).
    const longa = alvo
      .split(" ")
      .filter((w) => w.length >= 4)
      .sort((a, b) => b.length - a.length)[0];
    i = longa ? t.indexOf(longa) : -1;
  }
  const inicio = i < 0 ? 0 : Math.max(0, i - 150);
  return texto.slice(inicio, inicio + tamanho);
}

// ---------------------------------------------------------------------------------------------------
// Coerência de contatos e endereços com a localidade da empresa.

const DDD_UF: Record<string, string[]> = {
  SP: ["11", "12", "13", "14", "15", "16", "17", "18", "19"],
  RJ: ["21", "22", "24"],
  ES: ["27", "28"],
  MG: ["31", "32", "33", "34", "35", "37", "38"],
  PR: ["41", "42", "43", "44", "45", "46"],
  SC: ["47", "48", "49"],
  RS: ["51", "53", "54", "55"],
  DF: ["61"],
  GO: ["61", "62", "64"],
  TO: ["63"],
  MT: ["65", "66"],
  MS: ["67"],
  AC: ["68"],
  RO: ["69"],
  BA: ["71", "73", "74", "75", "77"],
  SE: ["79"],
  PE: ["81", "87"],
  AL: ["82"],
  PB: ["83"],
  RN: ["84"],
  CE: ["85", "88"],
  PI: ["86", "89"],
  PA: ["91", "93", "94"],
  AM: ["92", "97"],
  RR: ["95"],
  AP: ["96"],
  MA: ["98", "99"],
};

/** UF de um texto de cidade ("Contagem - MG" → MG). */
export function ufDe(cidade: string | null | undefined): string | null {
  const m = /(?:^|[\s,/–-])([A-Z]{2})\s*$/.exec((cidade ?? "").trim());
  return m && UFS.has(m[1]!) ? m[1]! : null;
}

export function dddDe(telefone: string): string | null {
  const m = /^\s*(?:\+?55\s*)?\(?(\d{2})\)?/.exec(telefone);
  return m ? m[1]! : null;
}

/** UF(s) a que um DDD pertence. */
export function ufsDoDdd(ddd: string): string[] {
  return Object.entries(DDD_UF)
    .filter(([, d]) => d.includes(ddd))
    .map(([uf]) => uf);
}

/** O telefone é de outro estado? (null = não dá para saber). Nunca descarta: só aponta. */
export function telefoneDeOutroEstado(
  telefone: string,
  uf: string | null,
): string | null {
  if (!uf) return null;
  const ddd = dddDe(telefone);
  if (!ddd || ddd === "08" || ddd === "30") return null; // 0800 / 3003 (centrais nacionais)
  if (/^\s*(0800|300[0-9]|400[0-9])/.test(telefone.replace(/[()\s]/g, "")))
    return null;
  const ufs = ufsDoDdd(ddd);
  if (!ufs.length || ufs.includes(uf)) return null;
  return ufs.join("/");
}

/** UF publicada num endereço ("…, Redenção-PA, CEP …" → PA). */
export function ufDoEndereco(endereco: string): string | null {
  const m = new RegExp(
    `(?:[-–/,]\\s*|\\s)(${[...UFS].join("|")})(?=\\b(?!\\.)|\\s*,|\\s*$|\\s+CEP)`,
  ).exec(endereco);
  return m ? m[1]! : null;
}
