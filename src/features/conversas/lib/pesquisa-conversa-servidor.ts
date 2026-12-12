import "server-only";

import { classificarDados } from "@/features/motores/lib/envio-minimo";
import {
  type DependenciasCentral,
  pesquisar,
} from "@/features/pesquisa/lib/central";
import type { ResultadoPesquisa } from "@/features/pesquisa/lib/tipos";

import {
  blocoPesquisa,
  blocoPesquisaIndisponivel,
  pedidoDePesquisa,
} from "./pesquisa-conversa";
import type { Turno } from "./turno";

/**
 * Pesquisa geral da conversa pela CENTRAL (SerpApi na franquia → DuckDuckGo), quando a mensagem pede ou
 * precisa de informação atual. Nunca com dados pessoais/sensíveis na consulta. Contexto da telemetria e do
 * cache: o da conversa; na conversa Geral, o pessoal do proprietário. Exige a mesma permissão das pesquisas
 * por agente (tarefas:solicitar). null = não pesquisou (não era o caso); sem resultados = falhou.
 */
export async function pesquisarParaConversa(
  turno: Turno,
  etapa: (detalhe: string) => void,
  deps: DependenciasCentral = {},
): Promise<{
  bloco: ReturnType<typeof blocoPesquisa>;
  resultados: ResultadoPesquisa[] | null;
  mecanismo: ResultadoPesquisa["mecanismo"] | null;
  metadados: Record<string, unknown>;
} | null> {
  const pedido = pedidoDePesquisa(turno.texto, turno.pesquisaAnterior);
  if (!pedido || !turno.acesso.permissoes.has("tarefas:solicitar")) return null;
  const classe = classificarDados([
    { papel: "usuario", conteudo: pedido.consulta },
  ]);
  if (classe === "sensivel" || classe === "pessoal") return null;
  const contextoId =
    turno.escopo.contextoId ??
    turno.acesso.contextos.find((c) => c.tipo === "pessoal")?.id ??
    turno.acesso.contextos[0]?.id;
  if (!contextoId) return null;
  etapa("Pesquisando na internet…");
  const r = await pesquisar(
    {
      consulta: pedido.consulta,
      maximo: 6,
      usuarioId: turno.escopo.usuarioId,
      contextoId,
      conversaId: turno.conversaId,
      sinal: turno.sinal,
    },
    deps,
  ).catch((erro) => ({
    ok: false as const,
    erro: (erro as Error).message,
    tentativas: [],
    ms: 0,
  }));
  if (!r.ok || !r.resultados.length) {
    return {
      bloco: blocoPesquisaIndisponivel(),
      resultados: null,
      mecanismo: null,
      metadados: {
        consulta: pedido.consulta,
        ok: false,
        erro: r.ok ? "sem resultados" : r.erro,
      },
    };
  }
  const resultados = r.resultados.slice(0, 6);
  return {
    bloco: blocoPesquisa(pedido.consulta, resultados, {
      modoVoz: turno.modoVoz,
      hoje: new Date().toISOString().slice(0, 10),
    }),
    resultados,
    mecanismo: r.mecanismo,
    metadados: {
      consulta: pedido.consulta,
      ok: true,
      provedor: r.provedor,
      mecanismo: r.mecanismo,
      cache: r.cache,
      fontes: resultados.map((x) => x.url),
      ...(r.injecao.length && { injecao: r.injecao }),
    },
  };
}
