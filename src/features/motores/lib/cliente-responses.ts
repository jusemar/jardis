// Cliente da Responses API (formato OpenAI), usado pela OpenAI direta e pelo Vercel AI Gateway
// (https://ai-gateway.vercel.sh/v1/responses). Um contrato só para: saída estruturada (json_schema) e
// a ferramenta oficial Web Search da OpenAI (`{"type":"web_search"}`), com citações e fontes preservadas.
// PURO (fetch injetável): testado só com simuladores. Nenhuma chamada real acontece sem o portão do
// chamador (autorização, credencial, preço e reserva de orçamento).
import { z } from "zod";

import { detalheDoErro, ErroMotor, type UsoTokens } from "../types/motor";
import { mascarar } from "./envio-minimo";

export type WebSearchOpcoes = {
  /** low | medium | high: abrangência × custo (não garante número de fontes). */
  contexto: "low" | "medium" | "high";
  /** Localização aproximada (o país é sempre o Brasil). */
  cidade?: string | null;
  regiao?: string | null;
  dominiosBloqueados?: string[];
  /** Exigir a pesquisa (tool_choice "required") em vez de deixá-la opcional. */
  obrigatoria?: boolean;
};

export type PedidoResponses = {
  urlBase: string;
  /** Credencial decifrada no servidor; vai só no cabeçalho Authorization. */
  chave: string;
  modelo: string;
  instrucoes: string;
  entrada: string;
  sinal?: AbortSignal;
  maxSaida?: number;
  /** Teto de chamadas de ferramentas nativas (todas somadas) — controla o custo da pesquisa. */
  maxChamadasFerramentas?: number;
  esquema?: { nome: string; schema: object };
  webSearch?: WebSearchOpcoes;
  raciocinio?: "none" | "minimal" | "low" | "medium" | "high";
  /** Campos extras só do Gateway (ex.: providerOptions.gateway.only). */
  extras?: Record<string, unknown>;
  buscar?: typeof fetch;
};

export type Citacao = { url: string; titulo: string | null; trecho: string };
export type BuscaFeita = { tipo: string; consultas: string[] };

export type RespostaResponses = {
  id: string | null;
  modelo: string;
  texto: string;
  citacoes: Citacao[];
  /** URLs consultadas (include web_search_call.action.sources): costuma ser maior que as citações. */
  fontes: string[];
  buscas: BuscaFeita[];
  /** Ações "search" efetivamente feitas (são as cobradas pela OpenAI). */
  chamadasPesquisa: number;
  uso?: UsoTokens & { raciocinio?: number };
  ms: number;
};

const esquemaSaida = z.object({
  id: z.string().optional(),
  model: z.string().optional(),
  status: z.string().optional(),
  output: z
    .array(
      z
        .object({
          type: z.string(),
          action: z
            .object({
              type: z.string().optional(),
              query: z.string().optional(),
              queries: z.array(z.string()).optional(),
              sources: z
                .array(z.object({ url: z.string().optional() }).passthrough())
                .optional(),
            })
            .passthrough()
            .optional(),
          content: z
            .array(
              z
                .object({
                  type: z.string(),
                  text: z.string().optional(),
                  annotations: z
                    .array(
                      z
                        .object({
                          type: z.string(),
                          url: z.string().optional(),
                          title: z.string().optional(),
                          start_index: z.number().optional(),
                          end_index: z.number().optional(),
                        })
                        .passthrough(),
                    )
                    .optional(),
                })
                .passthrough(),
            )
            .optional(),
        })
        .passthrough(),
    )
    .default([]),
  usage: z
    .object({
      input_tokens: z.number(),
      output_tokens: z.number(),
      input_tokens_details: z
        .object({ cached_tokens: z.number().optional() })
        .nullish(),
      output_tokens_details: z
        .object({ reasoning_tokens: z.number().optional() })
        .nullish(),
    })
    .nullish(),
});

export function corpoResponses(p: PedidoResponses) {
  const ws = p.webSearch;
  return {
    model: p.modelo,
    instructions: p.instrucoes,
    input: p.entrada,
    // Sem estado guardado no provedor (a OpenAI guarda 30 dias por padrão quando store=true).
    store: false,
    ...(p.maxSaida !== undefined && { max_output_tokens: p.maxSaida }),
    ...(p.raciocinio && { reasoning: { effort: p.raciocinio } }),
    ...(p.esquema && {
      text: {
        format: {
          type: "json_schema",
          name: p.esquema.nome,
          schema: p.esquema.schema,
          // strict=false: o esquema dos agentes não segue todas as exigências do modo estrito; a
          // validação real é do código (Zod) e saída fora do contrato é descartada.
          strict: false,
        },
      },
    }),
    ...(ws && {
      tools: [
        {
          type: "web_search",
          search_context_size: ws.contexto,
          user_location: {
            type: "approximate",
            country: "BR",
            timezone: "America/Sao_Paulo",
            ...(ws.cidade && { city: ws.cidade }),
            ...(ws.regiao && { region: ws.regiao }),
          },
          ...(ws.dominiosBloqueados?.length && {
            filters: { blocked_domains: ws.dominiosBloqueados.slice(0, 100) },
          }),
        },
      ],
      tool_choice: ws.obrigatoria ? "required" : "auto",
      include: ["web_search_call.action.sources"],
    }),
    ...(p.maxChamadasFerramentas !== undefined && {
      max_tool_calls: p.maxChamadasFerramentas,
    }),
    ...p.extras,
  };
}

/** Normaliza a resposta: texto, citações (url_citation), fontes, buscas e uso informado. */
export function lerResposta(
  bruto: unknown,
  modelo: string,
  ms: number,
): RespostaResponses {
  const r = esquemaSaida.safeParse(bruto);
  if (!r.success)
    throw new ErroMotor("resposta_invalida", "Resposta fora do contrato.");
  const d = r.data;
  let texto = "";
  const citacoes: Citacao[] = [];
  const fontes = new Set<string>();
  const buscas: BuscaFeita[] = [];
  for (const item of d.output) {
    if (item.type === "web_search_call") {
      const a = item.action ?? {};
      buscas.push({
        tipo: a.type ?? "search",
        consultas: [...(a.queries ?? []), ...(a.query ? [a.query] : [])],
      });
      for (const s of a.sources ?? []) if (s.url) fontes.add(s.url);
    }
    if (item.type === "message")
      for (const c of item.content ?? []) {
        if (c.type !== "output_text" || !c.text) continue;
        const base = texto.length;
        texto += c.text;
        for (const a of c.annotations ?? []) {
          if (a.type !== "url_citation" || !a.url) continue;
          citacoes.push({
            url: a.url,
            titulo: a.title ?? null,
            trecho:
              a.start_index !== undefined && a.end_index !== undefined
                ? texto.slice(base + a.start_index, base + a.end_index)
                : "",
          });
        }
      }
  }
  const u = d.usage;
  const uso = u
    ? {
        entrada: u.input_tokens,
        saida: u.output_tokens,
        ...(u.input_tokens_details?.cached_tokens !== undefined && {
          cache: u.input_tokens_details.cached_tokens,
        }),
        ...(u.output_tokens_details?.reasoning_tokens !== undefined && {
          raciocinio: u.output_tokens_details.reasoning_tokens,
        }),
      }
    : undefined;
  return {
    id: d.id ?? null,
    modelo: d.model ?? modelo,
    texto: texto.trim(),
    citacoes,
    fontes: [...fontes],
    buscas,
    chamadasPesquisa: buscas.filter((b) => b.tipo === "search").length,
    ...(uso && { uso }),
    ms,
  };
}

export async function chamarResponses(
  p: PedidoResponses,
): Promise<RespostaResponses> {
  const buscar = p.buscar ?? fetch;
  const t0 = Date.now();
  let r: Response;
  try {
    r = await buscar(`${p.urlBase}/v1/responses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${p.chave}`,
      },
      body: JSON.stringify(corpoResponses(p)),
      signal: p.sinal,
      cache: "no-store",
    });
  } catch (erro) {
    if (p.sinal?.aborted) throw new ErroMotor("interrompido", "Interrompido.");
    // A mensagem do erro de rede nunca carrega a credencial (vai só no cabeçalho).
    throw new ErroMotor(
      "indisponivel",
      `Provedor indisponível: ${(erro as Error).message}`,
    );
  }
  if (!r.ok)
    throw new ErroMotor(
      r.status === 429
        ? "limite_atingido"
        : r.status === 401 || r.status === 403
          ? "sem_credencial"
          : r.status === 402
            ? "limite_atingido"
            : "indisponivel",
      `Provedor respondeu HTTP ${r.status}.`,
      await detalheDoErro(r, mascarar),
    );
  return lerResposta(
    await r.json().catch(() => null),
    p.modelo,
    Date.now() - t0,
  );
}

/** Custo estimado pelo uso INFORMADO (tokens de raciocínio já estão dentro da saída: não somar de novo). */
export function custoResponses(
  uso: UsoTokens | undefined,
  chamadasPesquisa: number,
  preco: {
    entradaPorMilhaoUSD: number;
    saidaPorMilhaoUSD: number;
    cacheEntradaPorMilhaoUSD: number | null;
    pesquisaPorMilUSD: number | null;
  },
): number | null {
  if (!uso) return null;
  const cache = uso.cache ?? 0;
  return (
    ((uso.entrada - cache) * preco.entradaPorMilhaoUSD +
      cache * (preco.cacheEntradaPorMilhaoUSD ?? preco.entradaPorMilhaoUSD) +
      uso.saida * preco.saidaPorMilhaoUSD) /
      1_000_000 +
    (chamadasPesquisa * (preco.pesquisaPorMilUSD ?? 0)) / 1000
  );
}
