import "server-only";

import {
  type FerramentasAgente,
  ferramentasOpenJarvis,
  type InfoTarefaFerramentas,
} from "@/features/agentes/lib/ferramentas";

import { type DependenciasCentral, pesquisar } from "./central";

// Ferramentas REAIS dos agentes: busca pela central de pesquisa do Jardis (SerpApi/Google ou Bing quando
// configurada e com franquia; DuckDuckGo gratuito automático) e leitura segura de páginas pela ponte do
// OpenJarvis (SSRF a cada redirecionamento, robots.txt, InjectionScanner). A origem registrada na tarefa
// é a dos provedores EFETIVAMENTE usados.

/** Ferramentas de UMA tarefa pela central (dependências injetáveis só nos testes, com simuladores). */
export function ferramentasDaCentral(
  info: InfoTarefaFerramentas,
  deps: DependenciasCentral = {},
): FerramentasAgente {
  const usados = new Set<string>();
  return {
    get origem() {
      const busca = usados.size
        ? [...usados].join(", ")
        : "nenhuma busca concluída";
      return `central de pesquisa do Jardis (${busca}) + leitura openjarvis:fetch_url`;
    },
    async busca(consulta, maximo, sinal, opcoes) {
      const r = await pesquisar(
        {
          consulta,
          maximo,
          ...(opcoes?.mecanismo ? { mecanismo: opcoes.mecanismo } : {}),
          usuarioId: info.usuarioId,
          contextoId: info.contextoId,
          agente: info.agente,
          tarefaId: info.tarefaId,
          conversaId: info.conversaId ?? null,
          sinal,
        },
        deps,
      );
      if (!r.ok)
        return {
          ok: false,
          erro: "ferramenta",
          detalhe: r.erro,
          ms: r.ms,
          tentativas: r.tentativas,
        };
      const motor =
        r.provedor === "serpapi" ? `serpapi/${r.mecanismo}` : r.provedor;
      usados.add(r.cache ? `${motor}, em cache` : motor);
      return {
        ok: true,
        motor: r.cache ? `${motor}, em cache` : motor,
        resultados: r.resultados.map((x) => ({
          titulo: x.titulo,
          url: x.url,
          resumo: x.descricao,
          ...(x.local ? { local: x.local } : {}),
        })),
        injecao: r.injecao,
        ms: r.ms,
        tentativas: r.tentativas,
        cache: r.cache,
      };
    },
    pagina: (url, sinal) => ferramentasOpenJarvis.pagina(url, sinal),
  };
}

/** Padrão do executor: sem tarefa identificada não há busca (a central exige quem pede e a empresa). */
export const ferramentasJardis: FerramentasAgente = {
  origem: "central de pesquisa do Jardis + leitura openjarvis:fetch_url",
  async busca() {
    return {
      ok: false,
      erro: "sem_tarefa",
      detalhe: "busca exige tarefa identificada",
    };
  },
  pagina: (url, sinal) => ferramentasOpenJarvis.pagina(url, sinal),
  paraTarefa: (info) => ferramentasDaCentral(info),
};
