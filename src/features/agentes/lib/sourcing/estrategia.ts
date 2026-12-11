// Avaliação do próprio trabalho e reformulação da estratégia (ficha 1.1.0, 2026-12-10). Puro.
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

export type AvaliacaoLocal = {
  localizacao: string;
  situacao: SituacaoLocal;
  confirmados: number;
  /** Prováveis com tipo compatível COM evidência (não “indeterminado”). */
  compativeis: number;
  /** Prováveis sem tipo determinado ou sem oferta confirmada. */
  incertos: number;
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
 * Avalia a qualidade atual por localização. “Atendida” = ao menos um fornecedor confirmado;
 * “parcial” = só prováveis com tipo compatível comprovado; “sem resultado” = nada aproveitável.
 */
export function avaliarQualidade(
  aceitos: FornecedorEncontrado[],
  lugares: (Localizacao | null)[],
): AvaliacaoLocal[] {
  return lugares.map((l) => {
    const daqui = aceitos.filter((f) => daLocalizacao(f, l));
    const confirmados = daqui.filter((f) => f.situacao === "confirmado").length;
    const compativeis = daqui.filter(
      (f) =>
        f.situacao === "provavel" &&
        f.tipo !== "indeterminado" &&
        (f.compatibilidade === "compativel" || f.compatibilidade === "parcial"),
    ).length;
    return {
      localizacao: rotulo(l),
      situacao: confirmados
        ? "atendida"
        : compativeis
          ? "parcial"
          : "sem_resultado",
      confirmados,
      compativeis,
      incertos: daqui.length - confirmados - compativeis,
    };
  });
}

/** Chave de equivalência: mesmas palavras relevantes (ordem, acentos e preposições não contam). */
export function chaveConsulta(c: string): string {
  return [...new Set(tokenizar(c))].sort().join(" ");
}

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
  tipo: "principal" | "sinonimo" | "fontes_locais" | "verificacao";
};

/**
 * Formulações alternativas para uma localização, em ordem profissional: outra formulação do tipo,
 * sinônimos comerciais/sinais B2B e, por fim, fontes locais (guias e fichas com endereço/telefone).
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
    {
      consulta: consultaPara(i, l, false),
      motivo: "consulta principal",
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
  feitas: string[];
  verificados: Set<string>;
  restantes: number;
  rodadasSemNovos: number;
  /** Consultas já feitas por localização (rótulo): reformula primeiro onde menos se tentou. */
  tentativas?: Record<string, number>;
}): ProximaAcao {
  if (p.avaliacao.every((a) => a.situacao === "atendida"))
    return {
      acao: "encerrar",
      motivo:
        "Qualidade suficiente: cada localização pedida tem ao menos um fornecedor confirmado com evidência.",
    };
  const pendentes = p.avaliacao.filter((a) => a.situacao !== "atendida");
  const nomes = pendentes.map((a) => a.localizacao).join(", ");
  if (p.restantes <= 0)
    return {
      acao: "encerrar",
      motivo: `Orçamento de consultas da tarefa esgotado; sem fornecedor confirmado em: ${nomes}.`,
    };
  if (p.rodadasSemNovos >= 2)
    return {
      acao: "encerrar",
      motivo: `As reformulações não trouxeram candidatos novos; sem fornecedor confirmado em: ${nomes}.`,
    };
  const ja = new Set(p.feitas.map(chaveConsulta));
  const tent = (a: AvaliacaoLocal) => p.tentativas?.[a.localizacao] ?? 0;
  const ordem = [
    ...pendentes.filter((a) => a.situacao === "sem_resultado"),
    ...pendentes.filter((a) => a.situacao === "parcial"),
  ].sort((a, b) => tent(a) - tent(b));
  for (const a of ordem) {
    const l = p.lugares.find((x) => rotulo(x) === a.localizacao) ?? null;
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
      (x) => !ja.has(chaveConsulta(x.consulta)),
    );
    if (e) return { acao: "pesquisar", estrategia: e, local: l };
  }
  return {
    acao: "encerrar",
    motivo: `Estratégias de pesquisa esgotadas sem fornecedor confirmado em: ${nomes}. Nada foi inventado.`,
  };
}
