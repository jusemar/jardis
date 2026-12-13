// EVIDÊNCIA DE UNIDADE numa cidade (2026-12-13): o que a fonte diz sobre estar em Contagem ou em BH. Separa
// matriz, filial, central de atendimento e simples entrega. Sede em outro estado não descarta a empresa; sem
// evidência de unidade ela é candidata a verificar, nunca uma filial presumida. Nada é completado de memória.
// Sem "server-only": funções puras, testadas sem rede.
import { formaDeDiretorio } from "@/features/agentes/lib/sourcing/identidade";
import { telefoneDeOutroEstado } from "@/features/agentes/lib/sourcing/identidade";
import { normalizar, radical } from "@/features/conhecimento/lib/texto";
import type { ResultadoPesquisa } from "@/features/pesquisa/lib/tipos";

import {
  type Busca,
  dobrar,
  ENDERECO,
  FORNECIMENTO,
  type LugarDaBusca,
  nomeDaUf,
  palavras,
  TELEFONE,
} from "./busca-conversa";

export type UnidadeNaCidade = {
  /** Número do resultado (1…n). */
  numero: number;
  nome: string;
  papel: "matriz" | "filial" | "unidade";
  endereco: string | null;
  telefone: string | null;
  /** De quem é o telefone; null = não há telefone. */
  telefoneDe: "unidade" | "central" | "indefinido" | null;
  falta: string[];
};
export type AvaliacaoDaBusca = {
  cidades: { lugar: LugarDaBusca; unidades: UnidadeNaCidade[] }[];
  /** Atividade e produto conferem, mas nenhuma cidade pedida foi comprovada. */
  aVerificar: { numero: number; nome: string; motivo: string }[];
};

const ATIVIDADE = /\b(distribuicao|importacao|importadora|revenda)\b/;
const FILIAL =
  /\b(filia(l|is)|unidades?|lojas?|centros? de distribuicao|cds?)\b/;
const MATRIZ = /\b(matriz|sede)\b/;
const CENTRAL =
  /\b(centra(l|is)(?: de (?:atendimento|vendas|relacionamento))?|sac|televendas|atendimento (?:nacional|ao cliente))\b/;

const nomeDaCidade = (l: LugarDaBusca) =>
  normalizar(l.nome).replace(/[^a-z0-9]+/g, "[\\s'-]+");

/** O texto sem as menções à cidade que não são presença: entrega, atendimento e central telefônica. */
function semAtendimento(t: string, nome: string) {
  const meio = `(?:\\s+[^\\s.;]+){0,5}?\\s+(?:em|a|para|de|toda|todo)\\s+(?:[^.;]{0,60}\\b)?${nome}\\b(?:\\s*[-–/,(]+\\s*[a-z]{2}\\b)?`;
  return t
    .replace(new RegExp(`\\b(?:entreg|atend|envi|frete)\\w*${meio}`, "g"), " ")
    .replace(
      new RegExp(
        `\\b(?:central|sac|televendas)\\b[^.;|]{0,40}\\b${nome}\\b`,
        "g",
      ),
      " ",
    );
}

function comprovaCidade(r: ResultadoPesquisa, l: LugarDaBusca) {
  const nome = nomeDaCidade(l);
  const uf = l.uf
    ? `(?:${l.uf.toLowerCase()}|${normalizar(nomeDaUf(l.uf))})`
    : "[a-z]{2}";
  const t = semAtendimento(
    dobrar(`${r.titulo} . ${r.descricao} . ${r.local?.endereco ?? ""}`),
    nome,
  );
  return (
    new RegExp(`\\b${nome}\\s*[-–—/,(|]+\\s*${uf}\\b`).test(t) ||
    new RegExp(
      `\\b(?:em|cidade de|municipio de|filia(?:l|is)(?: de)?|unidades?(?: de)?|matriz)\\s*:?\\s+(?:[^.;|]{0,40}(?:,| e)\\s+)?${nome}\\b`,
    ).test(t) ||
    (!!r.local?.endereco &&
      new RegExp(`\\b${nome}\\b`).test(dobrar(r.local.endereco)))
  );
}

/** Trechos da fonte, um por endereço publicado, com o que vem antes (rótulo) e depois (telefone). */
function trechosDeEndereco(texto: string) {
  const inicios = [
    ...texto.matchAll(new RegExp(ENDERECO.source.split("[\\p{Lu}")[0]!, "giu")),
  ]
    .map((m) => m.index)
    .filter((i) => ENDERECO.exec(texto.slice(i))?.index === 0);
  return inicios.map((i, k) => ({
    antes: texto.slice(k ? inicios[k - 1]! : 0, i),
    trecho: texto.slice(i, inicios[k + 1] ?? texto.length),
  }));
}

/** Papel citado por último antes do ponto ("Matriz: São Paulo. Filial: " → filial). */
function papelCitado(antes: string): UnidadeNaCidade["papel"] {
  const t = dobrar(antes);
  const ultimo = (re: RegExp) =>
    [...t.matchAll(new RegExp(re.source, "g"))].at(-1)?.index ?? -1;
  const f = ultimo(FILIAL);
  const m = ultimo(MATRIZ);
  return f < 0 && m < 0
    ? "unidade"
    : m > f
      ? "matriz"
      : /\bfilia/.test(t.slice(f))
        ? "filial"
        : "unidade";
}

const ehCentral = (telefone: string, antes: string, uf: string | null) =>
  /^\(?(?:0800|[34]00\d)/.test(telefone.trim()) ||
  CENTRAL.test(dobrar(antes)) ||
  telefoneDeOutroEstado(telefone, uf) !== null;

function unidadeEm(
  r: ResultadoPesquisa,
  numero: number,
  l: LugarDaBusca,
  qualificadores: string[],
): UnidadeNaCidade {
  const cidade = new RegExp(`\\b${nomeDaCidade(l)}\\b`);
  const texto = `${r.titulo} | ${r.descricao}`;
  const doLocal =
    r.local?.endereco && cidade.test(dobrar(r.local.endereco)) ? r.local : null;
  // O endereço tem de ser o DESTA cidade: o da matriz ou de outra filial não serve.
  const trechos = trechosDeEndereco(texto);
  const achado = trechos.find(({ trecho }) => {
    const m = cidade.exec(dobrar(trecho));
    return !!m && m.index <= 110 && !/[;|]/.test(trecho.slice(0, m.index));
  });
  let endereco = doLocal?.endereco ?? null;
  let telefone = doLocal?.telefone ?? null;
  let telefoneDe: UnidadeNaCidade["telefoneDe"] = telefone
    ? ehCentral(telefone, "", l.uf)
      ? "central"
      : "unidade"
    : null;
  if (!endereco && achado) {
    const fim = cidade.exec(dobrar(achado.trecho))!;
    const uf = /^\s*[-–/,(]+\s*[A-Za-z]{2}\b\)?/.exec(
      achado.trecho.slice(fim.index + fim[0].length),
    );
    endereco = achado.trecho
      .slice(0, fim.index + fim[0].length + (uf?.[0].length ?? 0))
      .trim();
  }
  if (!telefone) {
    const fones = (t: string) =>
      [...t.matchAll(TELEFONE)].map((m) => ({
        valor: m[0].trim(),
        antes: t.slice(Math.max(0, m.index - 45), m.index),
      }));
    const daUnidade = achado
      ? fones(achado.trecho).find((f) => !ehCentral(f.valor, f.antes, l.uf))
      : undefined;
    const outros = fones(texto);
    const central = outros.find((f) => ehCentral(f.valor, f.antes, l.uf));
    const escolhido = daUnidade ?? central ?? outros[0];
    if (escolhido) {
      telefone = escolhido.valor;
      telefoneDe = daUnidade
        ? "unidade"
        : central
          ? "central"
          : // Um único endereço na fonte, o desta cidade: o telefone publicado é dele.
            achado && trechos.length === 1
            ? "unidade"
            : "indefinido";
    }
  }
  const t = dobrar(texto);
  const mencao = cidade.exec(t);
  const falta = [
    ...(endereco ? [] : ["endereço"]),
    ...(!telefone
      ? ["telefone"]
      : telefoneDe === "unidade"
        ? []
        : ["telefone próprio da unidade"]),
    ...qualificadores
      .filter((q) => !dobrar(texto).includes(radical(q)))
      .map((q) => `a fonte não cita “${q}”`),
  ];
  return {
    numero,
    nome: nomeDoResultado(r),
    papel: papelCitado(
      achado?.antes ?? texto.slice(0, mencao?.index ?? 0).slice(-60),
    ),
    endereco,
    telefone,
    telefoneDe,
    falta,
  };
}

export const nomeDoResultado = (r: ResultadoPesquisa) =>
  (r.local?.nome ?? r.titulo.split(/\s+[—–|-]\s+|\s*[|:]\s*/)[0]!)
    .replace(/[[\]\r\n]+/g, " ")
    .trim()
    .slice(0, 80);

function motivoDaDuvida(r: ResultadoPesquisa, b: Busca) {
  const t = dobrar(`${r.titulo}. ${r.descricao}`);
  const cidades = b.lugares.map((l) => l.nome).join(" ou ");
  const atende = b.lugares.some((l) =>
    new RegExp(`\\b${nomeDaCidade(l)}\\b`).test(t),
  );
  if (/\b(entreg|atend|envi)\w*/.test(t) && atende)
    return `a fonte fala em entrega ou atendimento na região, sem comprovar unidade em ${cidades}`;
  if (/\bfilia(l|is)\b/.test(t))
    return `a fonte cita filiais, mas não comprova uma em ${cidades}`;
  if (/\b(nacional|todo o (brasil|pais)|todos os estados)\b/.test(t))
    return `a fonte informa atuação nacional, sem comprovar unidade em ${cidades}`;
  return `a fonte não comprova unidade em ${cidades}`;
}

/** null = a conferência não se aplica (não é busca por fornecedor numa cidade). */
export function avaliarUnidades(
  b: Busca,
  resultados: ResultadoPesquisa[],
): AvaliacaoDaBusca | null {
  if (!FORNECIMENTO.test(b.quem) || b.lugares.some((l) => l.ampla)) return null;
  // "pneus de carro": o núcleo ("pneus") ou um item citado tem de aparecer; "carro" sozinho não basta.
  const [nucleo, ...qualificadores] = palavras(b.produto ?? "");
  const criterios = [
    ...(nucleo ? [nucleo] : []),
    ...palavras(b.itens.join(" ")),
  ];
  const candidatos = resultados.flatMap((r, i) => {
    const t = dobrar(`${r.titulo} ${r.descricao} ${r.local?.categoria ?? ""}`);
    const radicais = palavras(t).map(radical);
    return (FORNECIMENTO.test(t) || ATIVIDADE.test(t)) &&
      (!criterios.length ||
        criterios.some((p) =>
          radicais.some((x) => x.startsWith(radical(p))),
        )) &&
      // Página com a lista de várias empresas não confirma nenhuma.
      formaDeDiretorio(r.url, r.titulo, r.descricao) !== "lista"
      ? [{ r, numero: i + 1 }]
      : [];
  });
  const cidades = b.lugares.map((lugar) => ({
    lugar,
    unidades: candidatos
      .filter(({ r }) => comprovaCidade(r, lugar))
      .map(({ r, numero }) => unidadeEm(r, numero, lugar, qualificadores)),
  }));
  const comUnidade = new Set(
    cidades.flatMap((c) => c.unidades.map((u) => u.numero)),
  );
  return {
    cidades,
    aVerificar: candidatos
      .filter(({ numero }) => !comUnidade.has(numero))
      .slice(0, 5)
      .map(({ r, numero }) => ({
        numero,
        nome: nomeDoResultado(r),
        motivo: motivoDaDuvida(r, b),
      })),
  };
}

/** Números dos resultados com unidade comprovada em alguma das cidades. */
export const numerosConfirmados = (a: AvaliacaoDaBusca) =>
  [...new Set(a.cidades.flatMap((c) => c.unidades.map((u) => u.numero)))].sort(
    (x, y) => x - y,
  );
