import "server-only";

import {
  classificarDados,
  mascarar,
  mascararPublico,
} from "@/features/motores/lib/envio-minimo";
import {
  type DependenciasCentral,
  pesquisar,
} from "@/features/pesquisa/lib/central";
import type { ResultadoPesquisa } from "@/features/pesquisa/lib/tipos";

import {
  ampliacaoSugerida,
  type Busca,
  citaEmpresaPropria,
  descreverBusca,
  type EstadoDaPesquisa,
} from "./busca-conversa";
import {
  type AvaliacaoDaBusca,
  avaliarUnidades,
  numerosConfirmados,
} from "./evidencia-local";
import {
  avisoCidadesSemUnidade,
  blocoPesquisa,
  blocoPesquisaIndisponivel,
  pareceInstrucao,
  textoSemConfirmacao,
  textoSemPesquisa,
} from "./pesquisa-conversa";
import type { Turno } from "./turno";

/** Tamanho máximo do bloco de resultados: a reserva do orçamento é feita antes, já contando com ele. */
export const MAX_BLOCO_PESQUISA = 12_000;
const MAX_RESULTADOS = 12;

export type PesquisaDoTurno = {
  estado: EstadoDaPesquisa;
  bloco: ReturnType<typeof blocoPesquisa>;
  resultados: ResultadoPesquisa[] | null;
  mecanismo: ResultadoPesquisa["mecanismo"] | null;
  avaliacao: AvaliacaoDaBusca | null;
  /** O código responde sozinho (cidade sem comprovação, consulta bloqueada): nenhum modelo é chamado. */
  respostaCodigo?: string;
  /** Aviso do código no fim da resposta (cidade sem unidade comprovada e a pergunta antes de ampliar). */
  complemento?: string;
  metadados: Record<string, unknown>;
};

/**
 * Executa a pesquisa JÁ DECIDIDA para o turno, pela CENTRAL (SerpApi na franquia confirmada). Na conversa o
 * DuckDuckGo nunca é usado, nem o que ele deixou no cache. A consulta sai sem dados pessoais nem empresas do
 * proprietário; o que volta é mascarado e limitado antes de ir ao modelo. Exige a permissão das pesquisas por
 * agente (tarefas:solicitar).
 */
export async function pesquisarParaConversa(
  turno: Turno,
  pedido: { consulta: string; busca: Busca },
  etapa: (detalhe: string) => void,
  deps: DependenciasCentral = {},
): Promise<PesquisaDoTurno> {
  const { busca, consulta } = pedido;
  const descricao = descreverBusca(busca);
  const base = { consulta, busca };
  const semResultados = (
    estado: "bloqueada" | "indisponivel" | "sem_resultados",
    erro: string,
    respostaCodigo?: string,
  ): PesquisaDoTurno => ({
    estado,
    bloco: blocoPesquisaIndisponivel(
      descricao,
      estado === "sem_resultados" ? estado : "indisponivel",
    ),
    resultados: null,
    mecanismo: null,
    avaliacao: null,
    // Empresas, lugares e contatos sem nenhuma fonte: o modelo os inventaria. Quem responde é o código.
    ...((respostaCodigo || busca.lugares.length || busca.produto) && {
      respostaCodigo: respostaCodigo ?? textoSemPesquisa(descricao, estado),
    }),
    metadados: {
      // Consulta bloqueada não é gravada de novo: ela contém o que não deve circular.
      ...(estado === "bloqueada" ? {} : base),
      ok: false,
      estado,
      erro,
    },
  });
  if (!turno.acesso.permissoes.has("tarefas:solicitar"))
    return semResultados(
      "bloqueada",
      "sem permissão",
      "A sua conta não tem permissão para pesquisar na internet por aqui. Nenhuma pesquisa foi feita.",
    );
  const aConferir = `${consulta}\n${turno.texto}`;
  if (
    classificarDados([{ papel: "usuario", conteudo: aConferir }]) !== "geral" ||
    mascarar(consulta).mascarados
  )
    return semResultados(
      "bloqueada",
      "dados pessoais na consulta",
      "Não pesquisei: a mensagem traz um dado pessoal ou sigiloso, que não envio para fora. Refaça o pedido sem ele e eu pesquiso.",
    );
  if (citaEmpresaPropria(consulta))
    return semResultados(
      "bloqueada",
      "empresa própria na consulta",
      "Não pesquisei: a consulta citava uma das suas empresas, e isso fica só nos registros do Jardis. Se quiser uma busca pública, refaça o pedido sem o nome dela.",
    );
  const contextoId =
    turno.escopo.contextoId ??
    turno.acesso.contextos.find((c) => c.tipo === "pessoal")?.id ??
    turno.acesso.contextos[0]?.id;
  if (!contextoId) return semResultados("indisponivel", "sem contexto");
  etapa("Pesquisando na internet…");
  const r = await pesquisar(
    {
      consulta,
      maximo: 6,
      usuarioId: turno.escopo.usuarioId,
      contextoId,
      conversaId: turno.conversaId,
      semDuckDuckGo: true,
      sinal: turno.sinal,
    },
    deps,
  ).catch((erro) => ({
    ok: false as const,
    erro: (erro as Error).message,
    tentativas: [],
    ms: 0,
  }));
  if (!r.ok) return semResultados("indisponivel", r.erro);
  // Texto que dá ordens ao assistente não é informação: o resultado inteiro sai.
  const uteis = r.resultados.filter(
    (x) => !pareceInstrucao(`${x.titulo}\n${x.descricao}`),
  );
  if (!uteis.length) return semResultados("sem_resultados", "sem resultados");
  // Os resultados locais (nome, endereço e telefone) vêm na mesma resposta, depois dos orgânicos: numa busca
  // por quem existe num lugar eles vêm primeiro.
  const ordenados = [
    ...uteis.filter((x) => x.local),
    ...uteis.filter((x) => !x.local).slice(0, 6),
  ]
    .slice(0, MAX_RESULTADOS)
    .map((x) => ({
      ...x,
      titulo: mascararPublico(x.titulo).texto,
      descricao: mascararPublico(x.descricao).texto,
    }));
  let resultados = ordenados;
  let avaliacao: AvaliacaoDaBusca | null;
  let bloco: PesquisaDoTurno["bloco"];
  for (;;) {
    avaliacao = avaliarUnidades(busca, resultados);
    bloco = blocoPesquisa(consulta, resultados, {
      modoVoz: turno.modoVoz,
      hoje: new Date().toISOString().slice(0, 10),
      pedido: descricao,
      avaliacao,
      verificacao: /\b(?:[eé] verdade|[eé] fake|[eé] mentira|[eé] boato)/i.test(
        turno.texto,
      ),
    });
    if (bloco.conteudo.length <= MAX_BLOCO_PESQUISA || resultados.length <= 1)
      break;
    resultados = resultados.slice(0, -1);
  }
  const confirmados = avaliacao && numerosConfirmados(avaliacao);
  const ampliarPara = confirmados ? ampliacaoSugerida(busca) : null;
  return {
    estado: confirmados?.length === 0 ? "sem_evidencia" : "concluida",
    bloco,
    avaliacao,
    ...(avaliacao &&
      ampliarPara &&
      (confirmados?.length
        ? { complemento: avisoCidadesSemUnidade(avaliacao, ampliarPara) }
        : {
            respostaCodigo: textoSemConfirmacao(
              busca,
              avaliacao,
              ampliarPara,
              resultados,
            ),
          })),
    resultados,
    mecanismo: r.mecanismo,
    metadados: {
      ...base,
      ok: true,
      estado: confirmados?.length === 0 ? "sem_evidencia" : "concluida",
      provedor: r.provedor,
      mecanismo: r.mecanismo,
      cache: r.cache,
      fontes: resultados.map((x) => x.url),
      ...(uteis.length < r.resultados.length && {
        descartados: r.resultados.length - uteis.length,
      }),
      ...(confirmados && { confirmados: confirmados.length }),
      ...(avaliacao && {
        porCidade: Object.fromEntries(
          avaliacao.cidades.map((c) => [c.lugar.nome, c.unidades.length]),
        ),
        aVerificar: avaliacao.aVerificar.length,
      }),
      ...(ampliarPara && { ampliarPara }),
      ...(r.injecao.length && { injecao: r.injecao }),
    },
  };
}
