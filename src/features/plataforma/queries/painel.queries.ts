import "server-only";

import { execFile } from "node:child_process";
import { freemem, totalmem } from "node:os";
import { promisify } from "node:util";

import { sql } from "drizzle-orm";

import { type BancoJardis, comEscopo } from "@/db/connection";
import type { ContaGateway } from "@/features/motores/lib/gateway-vercel";
import {
  avaliarConta,
  type ContaSerpApi,
} from "@/features/pesquisa/lib/serpapi";
import { ROTULO_MECANISMO } from "@/features/pesquisa/lib/tipos";

import {
  escopoPlataforma,
  lerConfiguracao,
  lerEstadoProvedor,
  listarCredenciais,
} from "../lib/configuracoes-servidor";
import { resumoProvedoresIA } from "../lib/provedores-ia";

// Dados do painel "Configurações → Provedores e consumo". Tudo vem do PostgreSQL (telemetria própria),
// do estado oficial sincronizado do provedor (Account API da SerpApi) ou da máquina. Valor que não
// existe aparece como indisponível (null), nunca como zero inventado.

type Contagem = {
  provedor: string;
  mecanismo: string | null;
  tipo: string;
  estado: string;
  n: number;
  pesquisas: number;
  ultimo: string | null;
};

async function contagens(usuarioId: string, desde: Date, db?: BancoJardis) {
  const r = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx.execute<Contagem>(sql`
        select provedor, mecanismo, tipo, estado, count(*)::int as n,
               coalesce(sum(pesquisas), 0)::int as pesquisas, max(ocorrido_em)::text as ultimo
          from consumo_servicos
         where ocorrido_em >= ${desde.toISOString()}::timestamptz
         group by 1, 2, 3, 4`),
    db,
  );
  return r.rows;
}

type UsoIA = {
  provedor: string;
  modelo: string | null;
  chamadas: number;
  falhas: number;
  latencia_media: number | null;
  tokens_entrada: number | null;
  tokens_saida: number | null;
  com_tokens: number;
  custo: string | null;
  ultimo: string | null;
};

async function usoIA(usuarioId: string, desde: Date, db?: BancoJardis) {
  const r = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx.execute<UsoIA>(sql`
        select provedor, modelo,
               count(*) filter (where estado in ('sucesso','falha'))::int as chamadas,
               count(*) filter (where estado = 'falha')::int as falhas,
               round(avg(latencia_ms) filter (where latencia_ms is not null))::int as latencia_media,
               sum(tokens_entrada)::int as tokens_entrada, sum(tokens_saida)::int as tokens_saida,
               count(tokens_entrada)::int as com_tokens,
               sum(custo_estimado)::text as custo, max(ocorrido_em)::text as ultimo
          from consumo_servicos
         where tipo = 'ia' and ocorrido_em >= ${desde.toISOString()}::timestamptz
         group by 1, 2 order by 1, 2`),
    db,
  );
  return r.rows;
}

type UsoAgente = {
  agente: string;
  provedor: string;
  modelo: string | null;
  mecanismo: string | null;
  chamadas: number;
  tokens_entrada: number | null;
  tokens_saida: number | null;
  tokens_cache: number | null;
  tokens_raciocinio: number | null;
  pesquisas: number | null;
  custo: string | null;
  custo_informado: string | null;
  tarefas: number;
};

/** Consumo de IA por agente, provedor, modelo e mecanismo (inclui a OpenAI Web Search). */
async function usoPorAgente(usuarioId: string, desde: Date, db?: BancoJardis) {
  const r = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx.execute<UsoAgente>(sql`
        select agente, provedor, modelo, mecanismo,
               count(*) filter (where estado in ('sucesso','falha'))::int as chamadas,
               sum(tokens_entrada)::int as tokens_entrada, sum(tokens_saida)::int as tokens_saida,
               sum(tokens_cache)::int as tokens_cache,
               sum((detalhe->>'tokensRaciocinio')::int)::int as tokens_raciocinio,
               sum(pesquisas)::int as pesquisas,
               sum(custo_estimado)::text as custo,
               sum((detalhe->>'custoInformadoUSD')::numeric)::text as custo_informado,
               count(distinct tarefa_id)::int as tarefas
          from consumo_servicos
         where tipo = 'ia' and agente is not null and provedor <> 'ollama'
           and ocorrido_em >= ${desde.toISOString()}::timestamptz
         group by 1, 2, 3, 4 order by 1, 2, 3, 4`),
    db,
  );
  return r.rows;
}

async function gastos(usuarioId: string, db?: BancoJardis) {
  const r = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx.execute<{ dia: string; mes: string; reservado: string }>(sql`
        select
          jardis_gasto_usd(date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')::text as dia,
          jardis_gasto_usd(date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')::text as mes,
          coalesce((select sum(custo_reservado) from consumo_servicos
                     where estado = 'reservada' and ocorrido_em > now() - interval '15 minutes'), 0)::text as reservado`),
    db,
  );
  return r.rows[0];
}

const exec = promisify(execFile);

/** Métricas leves e opcionais da máquina (sem monitoramento contínuo): GPU/VRAM, RAM e modelo carregado. */
export async function metricasLeves() {
  const gpu = await exec(
    "nvidia-smi",
    [
      "--query-gpu=name,memory.used,memory.total,utilization.gpu",
      "--format=csv,noheader,nounits",
    ],
    { timeout: 1500 },
  )
    .then(({ stdout }) => {
      const [nome, usada, total, uso] = stdout.trim().split(/\s*,\s*/);
      return {
        nome,
        vramUsadaMB: Number(usada),
        vramTotalMB: Number(total),
        usoPct: Number(uso),
      };
    })
    .catch(() => null);
  const carregados = await fetch("http://127.0.0.1:11434/api/ps", {
    signal: AbortSignal.timeout(1500),
    cache: "no-store",
  })
    .then((r) => (r.ok ? r.json() : null))
    .then(
      (d: { models?: { name: string; size_vram?: number }[] } | null) =>
        d?.models?.map((m) => m.name) ?? null,
    )
    .catch(() => null);
  return {
    gpu,
    ramUsadaMB: Math.round((totalmem() - freemem()) / 2 ** 20),
    ramTotalMB: Math.round(totalmem() / 2 ** 20),
    modelosCarregados: carregados,
  };
}

function inicioDoMesSP(agora = new Date()) {
  const local = new Date(
    agora.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }),
  );
  const desvio = agora.getTime() - local.getTime();
  local.setHours(0, 0, 0, 0);
  local.setDate(1);
  return new Date(local.getTime() + desvio);
}

export async function dadosPainelProvedores(
  usuarioId: string,
  db?: BancoJardis,
) {
  const mes = inicioDoMesSP();
  const [
    pesquisa,
    orcamento,
    ia,
    credenciais,
    estadoSerp,
    porProvedor,
    uso,
    gasto,
    provedoresIA,
    estadoGateway,
    agentesIA,
    porAgente,
  ] = await Promise.all([
    lerConfiguracao(usuarioId, "pesquisa", db),
    lerConfiguracao(usuarioId, "orcamento", db),
    lerConfiguracao(usuarioId, "ia", db),
    listarCredenciais(usuarioId, db),
    lerEstadoProvedor(usuarioId, "estado:serpapi", db),
    contagens(usuarioId, mes, db),
    usoIA(usuarioId, mes, db),
    gastos(usuarioId, db),
    resumoProvedoresIA(usuarioId, db),
    lerEstadoProvedor(usuarioId, "estado:vercel", db),
    lerConfiguracao(usuarioId, "agentes", db),
    usoPorAgente(usuarioId, mes, db),
  ]);
  const conta = (estadoSerp?.valor ?? null) as ContaSerpApi | null;
  const credSerp = credenciais.find((c) => c.provedor === "serpapi") ?? null;
  const da = (provedor: string, estado?: string) =>
    porProvedor
      .filter(
        (c) =>
          c.tipo === "pesquisa" &&
          c.provedor === provedor &&
          (!estado || c.estado === estado),
      )
      .reduce((s, c) => s + c.n, 0);
  const ultimoDe = (provedor: string) =>
    porProvedor
      .filter((c) => c.provedor === provedor && c.tipo === "pesquisa")
      .map((c) => c.ultimo)
      .filter(Boolean)
      .sort()
      .at(-1) ?? null;

  // Divergência: pesquisas bem-sucedidas que o Jardis registrou desde a última sincronização × o uso
  // oficial do mês. Só calculada quando há sincronização (senão, indisponível).
  const sucessoSerpMes = da("serpapi", "sucesso");
  const divergencia =
    conta?.usoDoMes != null ? conta.usoDoMes - sucessoSerpMes : null;
  const avaliacao = credSerp
    ? avaliarConta(conta, new Date(), orcamento.servicosPagos)
    : null;

  return {
    pesquisa,
    orcamento,
    ia,
    gasto: {
      diaUSD: Number(gasto?.dia ?? 0),
      mesUSD: Number(gasto?.mes ?? 0),
      reservadoUSD: Number(gasto?.reservado ?? 0),
    },
    serpapi: {
      configurada: !!credSerp,
      credencial: credSerp,
      ativa: pesquisa.serpapiAtiva,
      conta,
      sincronizadoEm: conta?.sincronizadoEm ?? null,
      bloqueio: avaliacao && !avaliacao.usar ? avaliacao.motivo : null,
      local: {
        sucessos: sucessoSerpMes,
        falhas: da("serpapi", "falha"),
        cache: porProvedor
          .filter((c) => c.tipo === "pesquisa" && c.estado === "cache")
          .reduce((s, c) => s + c.n, 0),
        bloqueadas: da("serpapi", "bloqueada"),
      },
      // Cada consulta e cada página (Google Maps) é uma linha de consumo: contadas separadamente.
      porMecanismo: ["google", "google_maps", "bing"]
        .map((m) => {
          const de = (estado: string) =>
            porProvedor
              .filter(
                (c) =>
                  c.tipo === "pesquisa" &&
                  c.provedor === "serpapi" &&
                  c.mecanismo === m &&
                  c.estado === estado,
              )
              .reduce((s, c) => s + c.n, 0);
          return {
            mecanismo: ROTULO_MECANISMO[m as "google"],
            sucessos: de("sucesso"),
            falhas: de("falha"),
            cache: de("cache"),
          };
        })
        .filter((x) => x.sucessos + x.falhas + x.cache > 0),
      divergencia,
    },
    duckduckgo: {
      total: da("duckduckgo"),
      sucessos: da("duckduckgo", "sucesso"),
      falhas: da("duckduckgo", "falha"),
      ultimoUso: ultimoDe("duckduckgo"),
    },
    provedoresIA,
    usoIA: uso,
    gateway: (estadoGateway?.valor ?? null) as ContaGateway | null,
    agentesIA,
    usoPorAgente: porAgente,
  };
}

export type DadosPainelProvedores = Awaited<
  ReturnType<typeof dadosPainelProvedores>
>;
