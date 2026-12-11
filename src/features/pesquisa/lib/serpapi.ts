// Adaptador SerpApi (Google e Bing) e Account API. PURO (fetch injetável): validado com simuladores.
// Documentação oficial consultada em 2026-12-10: https://serpapi.com/search-api,
// https://serpapi.com/bing-search-api, https://serpapi.com/account-api, https://serpapi.com/pricing.
// Resultados locais (2026-12-10, https://serpapi.com/local-pack): o bloco `local_results` (com `places`)
// é acrescentado ao JSON da MESMA pesquisa do Google; aproveitá-lo não faz nova requisição.
// Google Maps (2026-12-10, autorizado pelo proprietário SÓ dentro da franquia gratuita;
// https://serpapi.com/google-maps-api e /maps-local-results): `engine=google_maps`, `type=search`; a
// cidade vai no próprio `q` (`location` exigiria zoom e não combina com `ll`). Cada requisição é UMA
// pesquisa da mesma franquia; a paginação (`start` = 0, 20, 40…) é outra requisição, contada à parte.
// Resposta: `local_results` (lista de empresas) ou `place_results` (um único lugar).
//   - Só pesquisas bem-sucedidas contam na franquia; em cache (1 h), com erro ou falhas não contam.
//   - Account API e Locations API não consomem pesquisas.
//   - HTTP 429 serve tanto para o limite por hora quanto para a franquia esgotada (só a mensagem distingue).
// A chave vai só na URL da chamada ao provedor e NUNCA aparece em erros, logs ou resultados.
import { z } from "zod";

import { semSegredos } from "@/features/plataforma/lib/cifra";

import {
  dominioDe,
  type ErroPesquisa,
  type PedidoPesquisa,
  type RespostaProvedor,
  type ResultadoPesquisa,
} from "./tipos";

const BASE = "https://serpapi.com";
export const TEMPO_MAXIMO_MS = 20_000;

const esquemaOrganico = z.object({
  position: z.number().optional(),
  title: z.string().optional(),
  link: z.string().optional(),
  snippet: z.string().optional(),
  date: z.string().optional(),
});
const esquemaLugar = z
  .object({
    position: z.number().optional(),
    title: z.string().optional(),
    type: z.string().optional(),
    address: z.string().optional(),
    phone: z.string().optional(),
    place_id: z.string().optional(),
    data_cid: z.union([z.string(), z.number()]).optional(),
    website: z.string().optional(),
    links: z
      .object({ website: z.string().optional(), phone: z.string().optional() })
      .partial()
      .optional(),
  })
  .passthrough();
const esquemaBusca = z.object({
  search_metadata: z
    .object({ id: z.string().optional(), status: z.string().optional() })
    .partial()
    .optional(),
  organic_results: z.array(esquemaOrganico).optional(),
  // Documentado como objeto com `places`; aceita também a lista direta (Google Local).
  local_results: z
    .union([
      z.object({ places: z.array(esquemaLugar).optional() }).passthrough(),
      z.array(esquemaLugar),
    ])
    .optional(),
  // Google Maps: um único lugar quando a consulta identifica uma empresa só.
  place_results: esquemaLugar.optional(),
  error: z.string().optional(),
});

/** Até 5 empresas do bloco local, normalizadas (só http(s); sem links internos da SerpApi). */
export function lugaresLocais(
  local: z.infer<typeof esquemaBusca>["local_results"],
  mecanismo: PedidoPesquisa["mecanismo"],
  posicaoInicial: number,
  maximo = 5,
): ResultadoPesquisa[] {
  const lista = Array.isArray(local) ? local : (local?.places ?? []);
  const r: ResultadoPesquisa[] = [];
  for (const l of lista) {
    if (!l.title) continue;
    const website = l.website ?? l.links?.website;
    const site = website && /^https?:\/\//.test(website) ? website : null;
    // Sem site: endereço público do lugar no Google Maps (CID: `data_cid` no Maps; `place_id`
    // numérico no bloco local da pesquisa normal).
    const cid = String(l.data_cid ?? l.place_id ?? "");
    const url =
      site ??
      (/^\d+$/.test(cid)
        ? `https://maps.google.com/?cid=${cid}`
        : `https://www.google.com/maps/search/${encodeURIComponent(`${l.title} ${l.address ?? ""}`.trim())}`);
    const telefone = l.phone ?? l.links?.phone ?? null;
    r.push({
      posicao: posicaoInicial + r.length,
      titulo: l.title.slice(0, 200),
      url,
      descricao: [l.type, l.address, telefone]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 500),
      data: null,
      dominio: dominioDe(url),
      provedor: "serpapi",
      mecanismo,
      local: {
        nome: l.title.slice(0, 200),
        categoria: l.type ?? null,
        endereco: l.address ?? null,
        telefone,
        site,
      },
    });
    if (r.length >= maximo) break;
  }
  return r;
}

/** Parâmetros da pesquisa: português do Brasil e localização Brasil; local opcional (cidade/estado). */
export function parametrosSerpApi(
  p: Omit<PedidoPesquisa, "sinal">,
  chave: string,
  localCanonico?: string | null,
) {
  const q = new URLSearchParams({
    engine: p.mecanismo,
    q: p.consulta,
    api_key: chave,
    output: "json",
  });
  if (p.mecanismo === "google_maps") {
    // Documentação: `gl` só afeta a Place Results API; a cidade vai no `q`; sem `location`/`ll`.
    q.set("type", "search");
    q.set("google_domain", "google.com.br");
    q.set("hl", "pt-br");
    if (p.inicio && p.inicio > 0) q.set("start", String(p.inicio));
    return q;
  }
  if (p.mecanismo === "google") {
    q.set("google_domain", "google.com.br");
    q.set("gl", "br");
    q.set("hl", "pt-br");
  } else {
    // Bing: mkt (idioma-país) define mercado e idioma; é exclusivo com cc.
    q.set("mkt", "pt-BR");
  }
  // Sem "num"/"count": não constam da documentação consultada; o máximo é aplicado localmente
  // (a quantidade de resultados não muda o consumo: 1 pesquisa = 1 crédito).
  if (localCanonico) q.set("location", localCanonico);
  return q;
}

/** Classifica um erro HTTP/mensagem da SerpApi. */
export function classificarErroSerpApi(
  http: number,
  mensagem: string,
): ErroPesquisa {
  const m = mensagem.toLowerCase();
  if (http === 401 || /invalid api key/.test(m)) return "credencial_invalida";
  if (/run out of searches|out of searches/.test(m)) return "franquia_esgotada";
  if (http === 429) return "limite_por_hora";
  if (http >= 500) return "indisponivel";
  return "resposta_invalida";
}

export async function pesquisarSerpApi(
  p: PedidoPesquisa,
  chave: string,
  opcoes: { buscar?: typeof fetch; localCanonico?: string | null } = {},
): Promise<RespostaProvedor> {
  const buscar = opcoes.buscar ?? fetch;
  const inicio = Date.now();
  const ms = () => Date.now() - inicio;
  const limite = AbortSignal.timeout(TEMPO_MAXIMO_MS);
  const sinal = p.sinal ? AbortSignal.any([p.sinal, limite]) : limite;
  let r: Response;
  try {
    r = await buscar(
      `${BASE}/search?${parametrosSerpApi(p, chave, opcoes.localCanonico)}`,
      {
        signal: sinal,
        cache: "no-store",
      },
    );
  } catch (erro) {
    if (p.sinal?.aborted) return { ok: false, erro: "cancelada", ms: ms() };
    if (limite.aborted) return { ok: false, erro: "tempo_esgotado", ms: ms() };
    return {
      ok: false,
      erro: "indisponivel",
      detalhe: semSegredos((erro as Error).message, [chave]).slice(0, 200),
      ms: ms(),
    };
  }
  const corpo = await r.json().catch(() => null);
  const dados = esquemaBusca.safeParse(corpo);
  const mensagem = dados.success ? (dados.data.error ?? "") : "";
  if (!r.ok)
    return {
      ok: false,
      erro: classificarErroSerpApi(r.status, mensagem),
      detalhe: semSegredos(mensagem, [chave]).slice(0, 200),
      http: r.status,
      ms: ms(),
    };
  if (!dados.success) return { ok: false, erro: "resposta_invalida", ms: ms() };
  // Resultado vazio vem com "error" ("Google hasn't returned any results…"): não é falha do serviço.
  if (p.mecanismo === "google_maps") {
    const lugares = dados.data.place_results
      ? [dados.data.place_results]
      : dados.data.local_results;
    return {
      ok: true,
      resultados: lugaresLocais(lugares, p.mecanismo, 1, p.maximo),
      idExterno: dados.data.search_metadata?.id,
      injecao: [],
      ms: ms(),
    };
  }
  const resultados: ResultadoPesquisa[] = (dados.data.organic_results ?? [])
    .filter((o) => o.link && /^https?:\/\//.test(o.link) && o.title)
    .slice(0, p.maximo)
    .map((o, i) => ({
      posicao: o.position ?? i + 1,
      titulo: o.title!.slice(0, 300),
      url: o.link!,
      descricao: (o.snippet ?? "").slice(0, 500),
      data: o.date ?? null,
      dominio: dominioDe(o.link!),
      provedor: "serpapi",
      mecanismo: p.mecanismo,
    }));
  // Resultados locais da MESMA resposta (sem consumo adicional), depois dos orgânicos.
  resultados.push(
    ...lugaresLocais(
      dados.data.local_results,
      p.mecanismo,
      resultados.length + 1,
    ),
  );
  return {
    ok: true,
    resultados,
    idExterno: dados.data.search_metadata?.id,
    injecao: [],
    ms: ms(),
  };
}

// ---- Account API (gratuita: não consome pesquisas) ----------------------------------------------

const esquemaConta = z.object({
  account_status: z.string().optional(),
  plan_name: z.string().nullable().optional(),
  plan_monthly_price: z.number().nullable().optional(),
  plan_renewal_date: z.string().nullable().optional(),
  searches_per_month: z.number().nullable().optional(),
  plan_searches_left: z.number().nullable().optional(),
  extra_credits: z.number().nullable().optional(),
  total_searches_left: z.number().nullable().optional(),
  this_month_usage: z.number().nullable().optional(),
  this_hour_searches: z.number().nullable().optional(),
  last_hour_searches: z.number().nullable().optional(),
  account_rate_limit_per_hour: z.number().nullable().optional(),
});

/** Estado OFICIAL da conta (só os campos de que o Jardis precisa; e-mail e chave nunca são guardados). */
export type ContaSerpApi = {
  sincronizadoEm: string;
  situacao: string | null;
  plano: string | null;
  precoMensalUSD: number | null;
  renovacao: string | null;
  pesquisasPorMes: number | null;
  restantesDoPlano: number | null;
  creditosExtras: number | null;
  restantesTotal: number | null;
  usoDoMes: number | null;
  pesquisasNaHora: number | null;
  limitePorHora: number | null;
  /** Último 429 de franquia esgotada / limite por hora vistos numa pesquisa (até a próxima sincronização). */
  bloqueio?: {
    motivo: "franquia_esgotada" | "limite_por_hora";
    em: string;
  } | null;
};

export async function consultarContaSerpApi(
  chave: string,
  buscar: typeof fetch = fetch,
): Promise<
  | { ok: true; conta: ContaSerpApi }
  | { ok: false; erro: ErroPesquisa; detalhe?: string }
> {
  let r: Response;
  try {
    r = await buscar(
      `${BASE}/account.json?${new URLSearchParams({ api_key: chave })}`,
      {
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      },
    );
  } catch (erro) {
    return {
      ok: false,
      erro: "indisponivel",
      detalhe: semSegredos((erro as Error).message, [chave]).slice(0, 200),
    };
  }
  const corpo = (await r.json().catch(() => null)) as { error?: string } | null;
  if (!r.ok)
    return {
      ok: false,
      erro: classificarErroSerpApi(r.status, corpo?.error ?? ""),
      detalhe: semSegredos(corpo?.error ?? `HTTP ${r.status}`, [chave]).slice(
        0,
        200,
      ),
    };
  const d = esquemaConta.safeParse(corpo);
  if (!d.success) return { ok: false, erro: "resposta_invalida" };
  const c = d.data;
  return {
    ok: true,
    conta: {
      sincronizadoEm: new Date().toISOString(),
      situacao: c.account_status ?? null,
      plano: c.plan_name ?? null,
      precoMensalUSD: c.plan_monthly_price ?? null,
      renovacao: c.plan_renewal_date ?? null,
      pesquisasPorMes: c.searches_per_month ?? null,
      restantesDoPlano: c.plan_searches_left ?? null,
      creditosExtras: c.extra_credits ?? null,
      restantesTotal: c.total_searches_left ?? null,
      usoDoMes: c.this_month_usage ?? null,
      pesquisasNaHora: c.this_hour_searches ?? null,
      limitePorHora: c.account_rate_limit_per_hour ?? null,
      bloqueio: null,
    },
  };
}

/**
 * A franquia pode ser usada AGORA? (decisão antes da reserva no banco). Saldo que não pode ser
 * confirmado → não usa (cai na alternativa gratuita). Plano pago só com serviços pagos autorizados.
 */
export function avaliarConta(
  conta: ContaSerpApi | null,
  agora: Date,
  servicosPagos: boolean,
): { usar: true } | { usar: false; motivo: ErroPesquisa } {
  if (!conta) return { usar: false, motivo: "saldo_nao_confirmado" };
  if (conta.situacao && conta.situacao.toLowerCase() !== "active")
    return { usar: false, motivo: "saldo_nao_confirmado" };
  if (conta.precoMensalUSD === null || conta.restantesTotal === null)
    return { usar: false, motivo: "saldo_nao_confirmado" };
  if (conta.precoMensalUSD > 0 && !servicosPagos)
    return { usar: false, motivo: "plano_pago_sem_autorizacao" };
  // Créditos extras são pagos: com plano gratuito, só a franquia do plano conta.
  const restantes =
    conta.precoMensalUSD > 0
      ? conta.restantesTotal
      : (conta.restantesDoPlano ?? 0);
  if (restantes <= 0) return { usar: false, motivo: "franquia_esgotada" };
  if (conta.bloqueio) {
    const desde = agora.getTime() - new Date(conta.bloqueio.em).getTime();
    if (conta.bloqueio.motivo === "limite_por_hora" && desde < 60 * 60_000)
      return { usar: false, motivo: "limite_por_hora" };
    if (conta.bloqueio.motivo === "franquia_esgotada")
      return { usar: false, motivo: "franquia_esgotada" };
  }
  return { usar: true };
}

/** Pesquisas restantes que o Jardis pode usar (plano gratuito: sem créditos extras pagos). */
export function restantesUtilizaveis(conta: ContaSerpApi) {
  return (conta.precoMensalUSD ?? 0) > 0
    ? (conta.restantesTotal ?? 0)
    : (conta.restantesDoPlano ?? 0);
}
