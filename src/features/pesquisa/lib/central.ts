import "server-only";

import { createHash } from "node:crypto";

import { and, eq, gt, sql } from "drizzle-orm";

import { type BancoJardis, comEscopo, type EscopoBanco } from "@/db/connection";
import { cachePesquisas, consumoServicos } from "@/db/schema";
import { verificarConsultaETextos } from "@/features/agentes/lib/ferramentas";
import { normalizar } from "@/features/conhecimento/lib/texto";
import {
  gravarEstadoProvedor,
  lerConfiguracao,
  lerEstadoProvedor,
  obterCredencial,
} from "@/features/plataforma/lib/configuracoes-servidor";

import { pesquisarDuckDuckGo } from "./duckduckgo";
import {
  avaliarConta,
  consultarContaSerpApi,
  type ContaSerpApi,
  pesquisarSerpApi,
  restantesUtilizaveis,
} from "./serpapi";
import type {
  ErroPesquisa,
  MecanismoPesquisa,
  RespostaCentral,
  RespostaProvedor,
  ResultadoPesquisa,
  Tentativa,
} from "./tipos";

// CENTRAL DE PESQUISA do Jardis (2026-12-10, aprovada pelo proprietário). Um único serviço para agentes e,
// no futuro, conversas, marketing e pesquisa geral — independente do modelo de IA.
// Estratégia:
//   1. Cache do mesmo contexto (pesquisa recente igual não sai de novo).
//   2. SerpApi (Google preferencial; Bing por escolha; Google Maps por escolha do agente para empresas
//      regionais — mesma franquia, cada consulta e cada página contadas à parte) — só com credencial, saldo OFICIAL confirmado pela
//      Account API (gratuita), plano gratuito (ou serviços pagos autorizados) e reserva atômica na franquia.
//   3. DuckDuckGo gratuito automático (sem credencial, sem cobrança, sem garantia de disponibilidade).
//   4. Tudo falhou → falha real registrada com os mecanismos tentados; nada inventado.
// Toda tentativa vira telemetria em consumo_servicos (reserva → sucesso/falha; cache; DuckDuckGo).

/** Sincroniza o saldo oficial quando a última leitura tiver mais que isso. */
const VALIDADE_SALDO_MS = 15 * 60_000;
const RETENTATIVA_MS = 1500;

export type PedidoCentral = {
  consulta: string;
  maximo: number;
  local?: string | null;
  /** Mecanismo escolhido (ex.: Google Maps para empresas regionais); padrão = o preferido na configuração. */
  mecanismo?: "google" | "bing" | "google_maps";
  /** Google Maps: deslocamento da paginação (0, 20, 40…); cada página é uma pesquisa da franquia. */
  inicio?: number;
  usuarioId: string;
  contextoId: string;
  agente?: string | null;
  tarefaId?: string | null;
  conversaId?: string | null;
  /** Conversa: nunca usa o DuckDuckGo, nem resultado dele guardado no cache. */
  semDuckDuckGo?: boolean;
  sinal?: AbortSignal;
};

export type DependenciasCentral = {
  db?: BancoJardis;
  buscar?: typeof fetch;
  duckduckgo?: typeof pesquisarDuckDuckGo;
  verificar?: typeof verificarConsultaETextos;
  esperar?: (ms: number) => Promise<void>;
};

function chaveCache(p: PedidoCentral) {
  return createHash("sha256")
    .update(
      `${normalizar(p.consulta)}|${p.maximo}|${normalizar(p.local ?? "")}|${p.mecanismo ?? ""}${p.inicio ? `|${p.inicio}` : ""}`,
    )
    .digest("hex");
}

const escopoDe = (p: PedidoCentral): EscopoBanco => ({
  usuarioId: p.usuarioId,
  contextoId: p.contextoId,
  modo: "contexto",
});

async function registrar(
  p: PedidoCentral,
  linha: Partial<typeof consumoServicos.$inferInsert> & {
    provedor: string;
    estado: typeof consumoServicos.$inferInsert.estado;
  },
  d: DependenciasCentral,
) {
  try {
    await comEscopo(
      escopoDe(p),
      (tx) =>
        tx.insert(consumoServicos).values({
          tipo: "pesquisa",
          usuarioId: p.usuarioId,
          contextoId: p.contextoId,
          agente: p.agente ?? null,
          tarefaId: p.tarefaId ?? null,
          conversaId: p.conversaId ?? null,
          ...linha,
        }),
      d.db,
    );
  } catch (erro) {
    console.error("[pesquisa] telemetria", (erro as Error).message);
  }
}

const locaisResolvidos = new Map<string, string | null>();

/** "São Paulo" → nome canônico da SerpApi no Brasil (Locations API, gratuita). Desconhecido → null. */
async function localCanonico(local: string, buscar: typeof fetch) {
  const k = normalizar(local);
  if (locaisResolvidos.has(k)) return locaisResolvidos.get(k)!;
  let canonico: string | null = null;
  try {
    const r = await buscar(
      `https://serpapi.com/locations.json?${new URLSearchParams({ q: local, limit: "10" })}`,
      { signal: AbortSignal.timeout(8000), cache: "no-store" },
    );
    const lista = (await r.json()) as {
      canonical_name?: string;
      country_code?: string;
    }[];
    canonico =
      lista.find((l) => l.country_code === "BR")?.canonical_name ?? null;
  } catch {
    canonico = null;
  }
  locaisResolvidos.set(k, canonico);
  return canonico;
}

/** Saldo oficial (sincroniza se velho ou ausente). null = não confirmado. */
export async function contaSerpApiAtual(
  usuarioId: string,
  chave: string,
  d: DependenciasCentral = {},
  forcar = false,
): Promise<{
  conta: ContaSerpApi | null;
  erro?: ErroPesquisa;
  detalhe?: string;
}> {
  const salvo = await lerEstadoProvedor(usuarioId, "estado:serpapi", d.db);
  const conta = (salvo?.valor ?? null) as ContaSerpApi | null;
  const recente =
    conta?.sincronizadoEm &&
    Date.now() - new Date(conta.sincronizadoEm).getTime() < VALIDADE_SALDO_MS;
  if (conta && recente && !forcar) return { conta };
  const r = await consultarContaSerpApi(chave, d.buscar);
  if (!r.ok) return { conta: null, erro: r.erro, detalhe: r.detalhe };
  await gravarEstadoProvedor(usuarioId, "estado:serpapi", r.conta, d.db);
  return { conta: r.conta };
}

async function marcarBloqueio(
  usuarioId: string,
  conta: ContaSerpApi,
  motivo: "franquia_esgotada" | "limite_por_hora",
  d: DependenciasCentral,
) {
  await gravarEstadoProvedor(
    usuarioId,
    "estado:serpapi",
    { ...conta, bloqueio: { motivo, em: new Date().toISOString() } },
    d.db,
  ).catch(() => undefined);
}

async function tentarSerpApi(
  p: PedidoCentral,
  mecanismo: "google" | "bing" | "google_maps",
  servicosPagos: boolean,
  limiteAutorizado: number | null,
  d: DependenciasCentral,
): Promise<{ resposta: RespostaProvedor | null; tentativa: Tentativa }> {
  const base = { provedor: "serpapi" as const, mecanismo };
  const chave = await obterCredencial(p.usuarioId, "serpapi", d.db);
  if (!chave)
    return {
      resposta: null,
      tentativa: { ...base, ok: false, erro: "nao_configurado" },
    };
  const { conta, erro, detalhe } = await contaSerpApiAtual(
    p.usuarioId,
    chave,
    d,
  );
  if (!conta)
    return {
      resposta: null,
      tentativa: {
        ...base,
        ok: false,
        erro: erro === "credencial_invalida" ? erro : "saldo_nao_confirmado",
        detalhe,
      },
    };
  const avaliacao = avaliarConta(conta, new Date(), servicosPagos);
  if (!avaliacao.usar)
    return {
      resposta: null,
      tentativa: { ...base, ok: false, erro: avaliacao.motivo },
    };

  // Reserva atômica (concorrência entre agentes/tarefas): nunca além da franquia, da hora ou do teto.
  const reserva = await comEscopo(
    escopoDe(p),
    (tx) =>
      tx.execute<{ id: string | null; motivo: string | null }>(sql`
        select * from jardis_reservar_pesquisa(
          'serpapi', ${mecanismo}, ${conta.sincronizadoEm}::timestamptz,
          ${restantesUtilizaveis(conta)}::int, ${conta.pesquisasNaHora}::int, ${conta.limitePorHora}::int,
          ${conta.usoDoMes}::int, ${limiteAutorizado}::int,
          ${p.contextoId}::uuid, ${p.agente ?? null}, ${p.tarefaId ?? null}::uuid, ${p.conversaId ?? null}::uuid)`),
    d.db,
  );
  const r0 = reserva.rows[0];
  const reservaId = r0?.id;
  if (!reservaId)
    return {
      resposta: null,
      tentativa: {
        ...base,
        ok: false,
        erro: (r0?.motivo ?? "saldo_nao_confirmado") as ErroPesquisa,
      },
    };

  const local = p.local
    ? await localCanonico(p.local, d.buscar ?? fetch)
    : null;
  const pedido = {
    consulta: p.consulta,
    maximo: p.maximo,
    mecanismo,
    local: p.local,
    inicio: p.inicio,
    sinal: p.sinal,
  };
  let r = await pesquisarSerpApi(pedido, chave, {
    buscar: d.buscar,
    localCanonico: local,
  });
  // Uma única nova tentativa só para falha transitória (rede/5xx); nunca para 4xx/429.
  if (
    !r.ok &&
    (r.erro === "indisponivel" || r.erro === "tempo_esgotado") &&
    !p.sinal?.aborted
  ) {
    await (d.esperar ?? ((ms) => new Promise((ok) => setTimeout(ok, ms))))(
      RETENTATIVA_MS,
    );
    r = await pesquisarSerpApi(pedido, chave, {
      buscar: d.buscar,
      localCanonico: local,
    });
  }
  if (!r.ok && (r.erro === "franquia_esgotada" || r.erro === "limite_por_hora"))
    await marcarBloqueio(p.usuarioId, conta, r.erro, d);

  await comEscopo(
    escopoDe(p),
    (tx) =>
      tx
        .update(consumoServicos)
        .set({
          estado: r.ok ? "sucesso" : "falha",
          latenciaMs: r.ms,
          // Sucesso: conta na franquia, salvo se for cache da SerpApi (não informado → NULL, contado
          // de forma conservadora até a próxima sincronização oficial). Erro/falha: não cobrada.
          cobrada: r.ok ? null : false,
          custoEstimado: "0",
          moeda: "USD",
          detalhe: r.ok
            ? {
                idExterno: r.idExterno ?? null,
                resultados: r.resultados.length,
                local,
                ...(p.inicio ? { pagina: p.inicio / 20 + 1 } : {}),
              }
            : {
                erro: r.erro,
                http: r.http ?? null,
                detalhe: r.detalhe ?? null,
              },
        })
        .where(eq(consumoServicos.id, reservaId)),
    d.db,
  );
  return {
    resposta: r,
    tentativa: r.ok
      ? { ...base, ok: true, ms: r.ms }
      : { ...base, ok: false, erro: r.erro, detalhe: r.detalhe, ms: r.ms },
  };
}

/** Pesquisa na internet pela central, com proteções, estratégia de provedores, cache e telemetria. */
// Pesquisas idênticas EM ANDAMENTO no mesmo contexto (ex.: dois agentes ao mesmo tempo): uma só
// consulta externa; os demais recebem o mesmo resultado, marcado como reaproveitado.
const emAndamento = new Map<string, Promise<RespostaCentral>>();

export async function pesquisar(
  p: PedidoCentral,
  d: DependenciasCentral = {},
): Promise<RespostaCentral> {
  const chave = `${p.semDuckDuckGo ? "sem-ddg" : ""}|${p.contextoId}|${chaveCache({ ...p, consulta: p.consulta.trim().slice(0, 300), maximo: maximoDe(p) })}`;
  const atual = emAndamento.get(chave);
  if (atual) {
    const r = await atual;
    return r.ok
      ? {
          ...r,
          cache: true,
          tentativas: [
            ...r.tentativas,
            {
              provedor: r.provedor,
              mecanismo: r.mecanismo,
              ok: true,
              cache: true,
            },
          ],
        }
      : r;
  }
  const promessa = pesquisarUmaVez(p, d);
  emAndamento.set(chave, promessa);
  try {
    return await promessa;
  } finally {
    emAndamento.delete(chave);
  }
}

/** Máximo de resultados: 10 na pesquisa normal; até 20 no Google Maps (uma página do Maps). */
const maximoDe = (p: PedidoCentral) =>
  Math.min(p.mecanismo === "google_maps" ? 20 : 10, Math.max(1, p.maximo));

async function pesquisarUmaVez(
  p: PedidoCentral,
  d: DependenciasCentral,
): Promise<RespostaCentral> {
  const inicio = Date.now();
  const tentativas: Tentativa[] = [];
  const fim = (erro: string): RespostaCentral => ({
    ok: false,
    erro,
    tentativas,
    ms: Date.now() - inicio,
  });
  const consulta = p.consulta.trim().slice(0, 300);
  if (!consulta) return fim("consulta vazia");
  const pedido = {
    ...p,
    consulta,
    maximo: maximoDe(p),
  };

  const config = await lerConfiguracao(p.usuarioId, "pesquisa", d.db);
  const orcamento = await lerConfiguracao(p.usuarioId, "orcamento", d.db);

  // 1. Cache do MESMO contexto (RLS): evita consultas externas e duplicidade entre agentes.
  const chave = chaveCache(pedido);
  if (config.cacheHoras > 0) {
    const [c] = await comEscopo(
      escopoDe(p),
      (tx) =>
        tx
          .select()
          .from(cachePesquisas)
          .where(
            and(
              eq(cachePesquisas.contextoId, p.contextoId),
              eq(cachePesquisas.chave, chave),
              gt(cachePesquisas.expiraEm, new Date()),
            ),
          ),
      d.db,
    );
    if (c && !(p.semDuckDuckGo && c.provedor === "duckduckgo")) {
      const provedor = c.provedor as "serpapi" | "duckduckgo";
      const mecanismo = (c.mecanismo ?? "duckduckgo") as MecanismoPesquisa;
      tentativas.push({ provedor, mecanismo, ok: true, cache: true });
      await registrar(
        pedido,
        {
          provedor,
          mecanismo,
          estado: "cache",
          pesquisas: 0,
          cobrada: false,
          custoEstimado: "0",
          moeda: "USD",
          latenciaMs: 0,
        },
        d,
      );
      return {
        ok: true,
        resultados: c.resultados as ResultadoPesquisa[],
        provedor,
        mecanismo,
        cache: true,
        tentativas,
        injecao: [],
        ms: Date.now() - inicio,
      };
    }
  }

  // 2. Proteções ANTES de qualquer envio (EgressGuard do OpenJarvis). Sem verificação, nada sai.
  const verificar = d.verificar ?? verificarConsultaETextos;
  const v = await verificar(consulta, [], p.sinal);
  if (!v)
    return fim(
      "verificação de segurança indisponível: a consulta não foi enviada",
    );
  if (!v.permitido) {
    tentativas.push({
      provedor: "serpapi",
      mecanismo: null,
      ok: false,
      erro: "egress",
      detalhe: v.categorias.join(", "),
    });
    return fim("consulta bloqueada pela proteção de dados (EgressGuard)");
  }

  let resposta: RespostaProvedor | null = null;
  let provedor: "serpapi" | "duckduckgo" = "serpapi";
  let mecanismo: MecanismoPesquisa = p.mecanismo ?? config.mecanismoPreferido;

  // 3. SerpApi (franquia confirmada e reservada).
  if (config.serpapiAtiva) {
    const t = await tentarSerpApi(
      pedido,
      mecanismo as "google" | "bing" | "google_maps",
      orcamento.servicosPagos,
      config.limiteMensalAutorizado,
      d,
    );
    tentativas.push(t.tentativa);
    if (t.resposta?.ok) resposta = t.resposta;
  } else
    tentativas.push({
      provedor: "serpapi",
      mecanismo,
      ok: false,
      erro: "desativado",
    });

  // 4. DuckDuckGo gratuito automático.
  if (
    !resposta &&
    config.duckduckgoAutomatico &&
    !p.semDuckDuckGo &&
    !p.sinal?.aborted
  ) {
    provedor = "duckduckgo";
    mecanismo = "duckduckgo";
    const r = await (d.duckduckgo ?? pesquisarDuckDuckGo)(
      consulta,
      pedido.maximo,
      p.sinal,
    );
    tentativas.push(
      r.ok
        ? { provedor, mecanismo, ok: true, ms: r.ms }
        : {
            provedor,
            mecanismo,
            ok: false,
            erro: r.erro,
            detalhe: r.detalhe,
            ms: r.ms,
          },
    );
    await registrar(
      pedido,
      {
        provedor,
        mecanismo,
        estado: r.ok ? "sucesso" : "falha",
        pesquisas: 1,
        cobrada: false,
        custoEstimado: "0",
        moeda: "USD",
        latenciaMs: r.ms,
        detalhe: r.ok
          ? { resultados: r.resultados.length }
          : { erro: r.erro, detalhe: r.detalhe ?? null },
      },
      d,
    );
    if (r.ok) resposta = r;
  }

  if (!resposta?.ok) {
    const tentados = tentativas
      .filter((t) => t.erro !== "nao_configurado" && t.erro !== "desativado")
      .map(
        (t) =>
          `${t.provedor}${t.mecanismo && t.mecanismo !== t.provedor ? `/${t.mecanismo}` : ""}: ${t.erro}${t.detalhe ? ` (${t.detalhe})` : ""}`,
      );
    return fim(
      tentados.length
        ? `nenhum provedor de pesquisa funcionou — ${tentados.join("; ")}`
        : "nenhum provedor de pesquisa disponível",
    );
  }

  // 5. Conteúdo externo é DADO: InjectionScanner também nos textos vindos da SerpApi.
  let injecao = resposta.injecao;
  if (provedor === "serpapi") {
    const textos = resposta.resultados.map(
      (x) => `${x.titulo}\n${x.descricao}`,
    );
    injecao = (await verificar(consulta, textos, p.sinal))?.injecao ?? [
      "verificacao_indisponivel",
    ];
  }

  if (config.cacheHoras > 0 && resposta.resultados.length)
    await comEscopo(
      escopoDe(p),
      (tx) =>
        tx
          .insert(cachePesquisas)
          .values({
            contextoId: p.contextoId,
            chave,
            consulta,
            provedor,
            mecanismo,
            resultados: resposta.resultados,
            expiraEm: new Date(Date.now() + config.cacheHoras * 3600_000),
          })
          .onConflictDoUpdate({
            target: [cachePesquisas.contextoId, cachePesquisas.chave],
            set: {
              provedor,
              mecanismo,
              resultados: resposta.resultados,
              criadoEm: new Date(),
              expiraEm: new Date(Date.now() + config.cacheHoras * 3600_000),
            },
          }),
      d.db,
    ).catch((e) => console.error("[pesquisa] cache", (e as Error).message));

  return {
    ok: true,
    resultados: resposta.resultados,
    provedor,
    mecanismo,
    cache: false,
    tentativas,
    injecao,
    ms: Date.now() - inicio,
  };
}
