// Avaliação do próprio trabalho e reformulação da estratégia (fichas 1.1.0 e 1.2.0, 2026-12-10). Puro.
// 1.2.0: empresas REGIONAIS são procuradas primeiro no mapa (Google Maps pela central, mesma franquia);
// a pesquisa normal do Google complementa e verifica. Uma localização só é “atendida” com relevância
// E abrangência: META_CONFIRMADOS confirmados com contato (referência, não cota), ou ao menos um depois
// de pesquisadas todas as fontes pertinentes (mapa e web) e sem candidato compatível ainda a verificar
// (1.3.0) — um único achado não encerra a pesquisa; o orçamento continua sendo o limite.
// Ciclo profissional LIMITADO: compreender → planejar → executar → AVALIAR → REFORMULAR → verificar →
// entregar. A avaliação decide, por localização, se a pesquisa já tem qualidade suficiente; se não tiver
// e ainda houver orçamento, escolhe a próxima ação: verificar um candidato promissor ou tentar outra
// formulação (sinônimos comerciais, sinais B2B, fontes locais/diretórios). Nunca repete consultas
// equivalentes, nunca roda sem limite e nunca exige quantidade mínima de fornecedores.
import { normalizar, tokenizar } from "@/features/conhecimento/lib/texto";

import { consultaPara } from "./classificacao";
import { ufDe } from "./identidade";
import type { Interpretacao, Localizacao, TipoPedido } from "./interpretacao";
import type { FornecedorEncontrado } from "./tipos";

export type SituacaoLocal = "atendida" | "parcial" | "sem_resultado";

/** Fonte da pesquisa: mapa (empresas com endereço/telefone) ou web (pesquisa normal). */
export type FontePesquisa = "mapa" | "web";

/** Confirmados que, sozinhos, tornam uma localização suficientemente pesquisada. */
export const META_CONFIRMADOS = 3;

/** Localização regional (cidade/estado): o mapa é pertinente. País inteiro: só a web. */
export const regional = (l: Localizacao | null) =>
  !!l && l.nome !== "Brasil" && !(l.ampla && !l.uf);

export type AvaliacaoLocal = {
  localizacao: string;
  situacao: SituacaoLocal;
  confirmados: number;
  /** Prováveis com tipo compatível COM evidência (não “indeterminado”). */
  compativeis: number;
  /** Prováveis sem tipo determinado ou sem oferta confirmada. */
  incertos: number;
  /** Fontes pertinentes ainda não pesquisadas nesta localização. */
  faltaFonte: FontePesquisa[];
};

const rotulo = (l: Localizacao | null) =>
  !l ? "Brasil" : `${l.nome}${l.uf && !l.ampla ? ` (${l.uf})` : ""}`;

function daLocalizacao(f: FornecedorEncontrado, l: Localizacao | null) {
  if (!l || l.nome === "Brasil") return true;
  const n = (s: string | null | undefined) => normalizar(s ?? "");
  return (
    n(f.cidade).startsWith(n(l.nome)) ||
    (l.ampla && !!l.uf && (f.cidade ?? "").includes(l.uf))
  );
}

/**
 * Avalia a qualidade atual por localização. “Atendida” = META_CONFIRMADOS confirmados, ou ao menos um
 * confirmado com todas as fontes pertinentes já pesquisadas; “parcial” = há confirmados ou prováveis
 * com tipo compatível comprovado, mas falta relevância ou abrangência; “sem resultado” = nada aproveitável.
 * Sem `fontes` informadas (compatibilidade), considera as fontes já pesquisadas.
 */
export function avaliarQualidade(
  aceitos: FornecedorEncontrado[],
  lugares: (Localizacao | null)[],
  fontes?: Record<string, FontePesquisa[]>,
): AvaliacaoLocal[] {
  return lugares.map((l) => {
    const pertinentes: FontePesquisa[] = regional(l)
      ? ["mapa", "web"]
      : ["web"];
    const faltaFonte = fontes
      ? pertinentes.filter((x) => !(fontes[rotulo(l)] ?? []).includes(x))
      : [];
    const daqui = aceitos.filter((f) => daLocalizacao(f, l));
    const confirmadosLista = daqui.filter((f) => f.situacao === "confirmado");
    const confirmados = confirmadosLista.length;
    // Relevância comercial: confirmado com contato comercial publicado (telefone, WhatsApp ou e-mail).
    const comContato = confirmadosLista.filter(
      (f) =>
        f.contatos.telefones.length ||
        f.contatos.emails.length ||
        (f.whatsapp?.length ?? 0) > 0,
    ).length;
    const compativeis = daqui.filter(
      (f) =>
        f.situacao === "provavel" &&
        f.tipo !== "indeterminado" &&
        (f.compatibilidade === "compativel" || f.compatibilidade === "parcial"),
    ).length;
    return {
      localizacao: rotulo(l),
      // META_CONFIRMADOS é referência operacional, não cota: a localização também é suficiente com um
      // confirmado útil depois de todas as fontes pertinentes, sem candidato compatível pendente.
      situacao:
        comContato >= META_CONFIRMADOS ||
        (comContato && !faltaFonte.length && !compativeis)
          ? "atendida"
          : confirmados || compativeis
            ? "parcial"
            : "sem_resultado",
      confirmados,
      compativeis,
      incertos: daqui.length - confirmados - compativeis,
      faltaFonte,
    };
  });
}

/**
 * Chave de equivalência: mesmas palavras relevantes (ordem, acentos e preposições não contam) NO MESMO
 * mecanismo — a mesma frase no mapa e na web são pesquisas diferentes.
 */
export function chaveConsulta(c: string, mecanismo?: "google_maps"): string {
  return `${mecanismo === "google_maps" ? "mapa:" : ""}${[...new Set(tokenizar(c))].sort().join(" ")}`;
}

/** Consulta já feita (com o mecanismo pedido). */
export type ConsultaFeita = { consulta: string; mecanismo?: "google_maps" };

const SINONIMOS: Record<TipoPedido, string[]> = {
  distribuidor: ["{p} para lojistas", "fornecedor de {p} para revenda"],
  atacadista: ["atacadista de {p}", "{p} para revenda"],
  fabricante: ["indústria de {p}", "{p} fabricação própria"],
  importador: ["importador de {p}", "{p} importado distribuidor"],
  fornecedor: ["atacado de {p}", "fabricante de {p}"],
  varejista: ["{p} loja física"],
  prestador: ["{p} empresa especializada"],
  representante: ["representante de {p}"],
};

export type Estrategia = {
  consulta: string;
  motivo: string;
  tipo: "mapa" | "principal" | "sinonimo" | "fontes_locais" | "verificacao";
  /** Google Maps pela central (empresas regionais); ausente = pesquisa normal. */
  mecanismo?: "google_maps";
};

export const fonteDe = (e: { mecanismo?: "google_maps" }): FontePesquisa =>
  e.mecanismo === "google_maps" ? "mapa" : "web";

/**
 * Estratégias para uma localização, em ordem profissional: mapa (só regional), pesquisa normal
 * (complementa com sites próprios), outra formulação do tipo, sinônimos comerciais/sinais B2B e, por
 * fim, fontes locais na web (guias e fichas com endereço/telefone).
 */
export function estrategiasPara(
  i: Interpretacao,
  l: Localizacao | null,
): Estrategia[] {
  const onde =
    l && l.nome !== "Brasil"
      ? ` ${l.nome}${l.uf && !l.ampla ? ` ${l.uf}` : ""}`
      : "";
  const r: Estrategia[] = [
    ...(regional(l)
      ? [
          {
            consulta: consultaPara(i, l, false),
            motivo:
              "empresas da região no mapa (endereço, telefone, categoria)",
            tipo: "mapa" as const,
            mecanismo: "google_maps" as const,
          },
        ]
      : []),
    {
      consulta: consultaPara(i, l, false),
      motivo: regional(l)
        ? "pesquisa na web para complementar (sites próprios e guias)"
        : "consulta principal",
      tipo: "principal",
    },
    {
      consulta: consultaPara(i, l, true),
      motivo: "outra formulação do tipo de fornecedor pedido",
      tipo: "sinonimo",
    },
    ...SINONIMOS[i.tipo].map((s) => ({
      consulta: `${s.replace("{p}", i.produto)}${onde}`.trim(),
      motivo: "sinônimo comercial / sinal de venda para empresas",
      tipo: "sinonimo" as const,
    })),
  ];
  if (onde)
    r.push({
      consulta: `${consultaPara(i, l, false)} telefone endereço`,
      motivo: "fontes locais (guias e fichas com endereço e telefone)",
      tipo: "fontes_locais",
    });
  return r;
}

/** Consulta para completar um candidato promissor (nome + cidade): busca o site e os contatos dele. */
export function consultaDeVerificacao(f: FornecedorEncontrado): string {
  const cidade = (f.cidade ?? "").replace(/\s*[-/,]\s*[A-Z]{2}$/, "").trim();
  const uf = ufDe(f.cidade);
  return `"${f.nome}"${cidade ? ` ${cidade}` : ""}${uf ? ` ${uf}` : ""}`.trim();
}

export type ProximaAcao =
  | { acao: "encerrar"; motivo: string }
  | {
      acao: "pesquisar";
      estrategia: Estrategia;
      local: Localizacao | null;
      alvo?: string;
    };

/**
 * Decide a próxima ação a partir da avaliação, do orçamento e do que já foi tentado. Prioridade:
 * localizações sem resultado (nova formulação) → localizações parciais (verificar o melhor candidato
 * ainda sem confirmação) → encerrar com o motivo.
 */
export function proximaAcao(p: {
  i: Interpretacao;
  lugares: (Localizacao | null)[];
  avaliacao: AvaliacaoLocal[];
  aceitos: FornecedorEncontrado[];
  feitas: (string | ConsultaFeita)[];
  verificados: Set<string>;
  restantes: number;
  rodadasSemNovos: number;
  /** Consultas já feitas por localização (rótulo): reformula primeiro onde menos se tentou. */
  tentativas?: Record<string, number>;
}): ProximaAcao {
  if (p.avaliacao.every((a) => a.situacao === "atendida"))
    return {
      acao: "encerrar",
      motivo: `Qualidade suficiente: cada localização pedida tem fornecedores confirmados com evidência (${META_CONFIRMADOS} ou mais, ou ao menos um depois de pesquisadas todas as fontes pertinentes).`,
    };
  const pendentes = p.avaliacao.filter((a) => a.situacao !== "atendida");
  const nomes = pendentes
    .map(
      (a) =>
        `${a.localizacao} (${a.confirmados ? `${a.confirmados} confirmado(s)` : "nenhum confirmado"})`,
    )
    .join(", ");
  if (p.restantes <= 0)
    return {
      acao: "encerrar",
      motivo: `Orçamento de consultas da tarefa esgotado; cobertura incompleta em: ${nomes}.`,
    };
  if (p.rodadasSemNovos >= 2)
    return {
      acao: "encerrar",
      motivo: `As reformulações não trouxeram candidatos novos; cobertura incompleta em: ${nomes}.`,
    };
  const ja = new Set(
    p.feitas.map((f) =>
      typeof f === "string"
        ? chaveConsulta(f)
        : chaveConsulta(f.consulta, f.mecanismo),
    ),
  );
  const tent = (a: AvaliacaoLocal) => p.tentativas?.[a.localizacao] ?? 0;
  const ordem = [
    ...pendentes.filter((a) => a.situacao === "sem_resultado"),
    ...pendentes.filter((a) => a.situacao === "parcial"),
  ].sort((a, b) => tent(a) - tent(b));
  for (const a of ordem) {
    const l = p.lugares.find((x) => rotulo(x) === a.localizacao) ?? null;
    // Fonte pertinente ainda não pesquisada (ex.: o mapa de uma cidade): abrangência primeiro.
    const fonteNova = estrategiasPara(p.i, l).find(
      (x) =>
        a.faltaFonte.includes(fonteDe(x)) &&
        !ja.has(chaveConsulta(x.consulta, x.mecanismo)),
    );
    if (fonteNova)
      return { acao: "pesquisar", estrategia: fonteNova, local: l };
    // Parcial: verificar o candidato mais promissor (tipo compatível, sem site próprio lido).
    if (a.situacao === "parcial") {
      const candidato = p.aceitos.find(
        (f) =>
          f.situacao === "provavel" &&
          f.tipo !== "indeterminado" &&
          f.compatibilidade === "compativel" &&
          daLocalizacao(f, l) &&
          (f.semSiteProprio || f.tipoFonte !== "site") &&
          !p.verificados.has(normalizar(f.nome)),
      );
      if (candidato) {
        const consulta = consultaDeVerificacao(candidato);
        if (!ja.has(chaveConsulta(consulta)))
          return {
            acao: "pesquisar",
            local: l,
            alvo: candidato.nome,
            estrategia: {
              consulta,
              motivo: `verificar o candidato “${candidato.nome}” (site, contatos e tipo)`,
              tipo: "verificacao",
            },
          };
      }
    }
    const e = estrategiasPara(p.i, l).find(
      (x) => !ja.has(chaveConsulta(x.consulta, x.mecanismo)),
    );
    if (e) return { acao: "pesquisar", estrategia: e, local: l };
  }
  return {
    acao: "encerrar",
    motivo: `Estratégias de pesquisa esgotadas; cobertura incompleta em: ${nomes}. Nada foi inventado.`,
  };
}
