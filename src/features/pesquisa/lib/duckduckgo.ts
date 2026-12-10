import "server-only";

import { ferramentasOpenJarvis } from "@/features/agentes/lib/ferramentas";

import { dominioDe, type ErroPesquisa, type RespostaProvedor } from "./tipos";

// DuckDuckGo: alternativa GRATUITA automática, pela ferramenta web_search do OpenJarvis (biblioteca `ddgs`,
// sem chave, com EgressGuard e InjectionScanner na ponte). Sem garantia de disponibilidade: o serviço
// já respondeu com tempo esgotado (2026-12-06) e com bloqueio anti-automação HTTP 202 (2026-12-10).
export async function pesquisarDuckDuckGo(
  consulta: string,
  maximo: number,
  sinal?: AbortSignal,
): Promise<RespostaProvedor> {
  const inicio = Date.now();
  const r = await ferramentasOpenJarvis.busca(consulta, maximo, sinal);
  const ms = r.ok ? r.ms : (r.ms ?? Date.now() - inicio);
  if (!r.ok) {
    const detalhe = r.detalhe ?? r.erro;
    const erro: ErroPesquisa =
      r.erro === "egress"
        ? "egress"
        : r.erro === "cancelada"
          ? "cancelada"
          : r.erro === "tempo_esgotado" || /timed out/i.test(detalhe)
            ? "tempo_esgotado"
            : "indisponivel";
    // "No results found" para consultas comuns costuma ser bloqueio anti-automação (HTTP 202 visto em
    // 2026-12-10), mas isso não é comprovável a cada vez: fica registrado como indisponibilidade com o detalhe.
    return { ok: false, erro, detalhe: detalhe.slice(0, 200), ms };
  }
  return {
    ok: true,
    resultados: r.resultados.slice(0, maximo).map((x, i) => ({
      posicao: i + 1,
      titulo: x.titulo,
      url: x.url,
      descricao: x.resumo,
      data: null,
      dominio: dominioDe(x.url),
      provedor: "duckduckgo",
      mecanismo: "duckduckgo",
    })),
    injecao: r.injecao,
    ms,
  };
}
