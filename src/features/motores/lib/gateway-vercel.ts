// Vercel AI Gateway — consultas de CONTA que não geram inferência nem custo (documentadas em
// https://vercel.com/docs/ai-gateway/sdks-and-apis/rest-api): saldo (GET /v1/credits) e custo oficial de
// uma geração (GET /v1/generation?id=gen_…). PURO (fetch injetável): testado só com simuladores.
//
// Atenção (documentação, 2026-12-11): o saldo NÃO separa crédito gratuito mensal de crédito comprado;
// comprar créditos muda a conta para o plano pago (o crédito gratuito deixa de valer); sem saldo, o
// Gateway responde 402. O Jardis nunca compra, recarrega nem ativa recarga automática.
import { z } from "zod";

export const URL_GATEWAY = "https://ai-gateway.vercel.sh";

const esquemaCreditos = z.object({
  balance: z.string(),
  total_used: z.string(),
  token_pass: z
    .object({ remaining: z.string(), resets_at: z.string().nullish() })
    .nullish(),
});

export type ContaGateway = {
  saldoUSD: number;
  usadoUSD: number;
  tokenPass: { restanteUSD: number; renovaEm: string | null } | null;
  sincronizadoEm: string;
};

export async function consultarCreditosGateway(
  chave: string,
  buscar: typeof fetch = fetch,
): Promise<{ ok: true; conta: ContaGateway } | { ok: false; erro: string }> {
  try {
    const r = await buscar(`${URL_GATEWAY}/v1/credits`, {
      headers: { Authorization: `Bearer ${chave}` },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (r.status === 401 || r.status === 403)
      return { ok: false, erro: "credencial_invalida" };
    if (!r.ok) return { ok: false, erro: `HTTP ${r.status}` };
    const d = esquemaCreditos.safeParse(await r.json().catch(() => null));
    if (!d.success) return { ok: false, erro: "resposta_invalida" };
    return {
      ok: true,
      conta: {
        saldoUSD: Number(d.data.balance),
        usadoUSD: Number(d.data.total_used),
        tokenPass: d.data.token_pass
          ? {
              restanteUSD: Number(d.data.token_pass.remaining),
              renovaEm: d.data.token_pass.resets_at ?? null,
            }
          : null,
        sincronizadoEm: new Date().toISOString(),
      },
    };
  } catch {
    // Nunca devolve a mensagem crua (não carrega a credencial, mas pode carregar a URL com detalhes).
    return { ok: false, erro: "indisponivel" };
  }
}

const esquemaGeracao = z.object({
  data: z.object({
    id: z.string(),
    total_cost: z.number().nullish(),
    provider_name: z.string().nullish(),
    model: z.string().nullish(),
    is_byok: z.boolean().nullish(),
    tokens_prompt: z.number().nullish(),
    tokens_completion: z.number().nullish(),
    native_tokens_reasoning: z.number().nullish(),
    native_tokens_cached: z.number().nullish(),
    billable_web_search_calls: z.number().nullish(),
  }),
});

export type GeracaoGateway = {
  custoUSD: number | null;
  provedorFinal: string | null;
  modelo: string | null;
  pesquisasCobradas: number | null;
};

/** Custo OFICIAL de uma geração (ingestão assíncrona: logo após o pedido pode ainda não existir). */
export async function consultarGeracaoGateway(
  chave: string,
  id: string,
  buscar: typeof fetch = fetch,
): Promise<GeracaoGateway | null> {
  if (!/^gen_[A-Za-z0-9]+$/.test(id)) return null;
  try {
    const r = await buscar(
      `${URL_GATEWAY}/v1/generation?${new URLSearchParams({ id })}`,
      {
        headers: { Authorization: `Bearer ${chave}` },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      },
    );
    if (!r.ok) return null;
    const d = esquemaGeracao.safeParse(await r.json().catch(() => null));
    if (!d.success) return null;
    return {
      custoUSD: d.data.data.total_cost ?? null,
      provedorFinal: d.data.data.provider_name ?? null,
      modelo: d.data.data.model ?? null,
      pesquisasCobradas: d.data.data.billable_web_search_calls ?? null,
    };
  } catch {
    return null;
  }
}
