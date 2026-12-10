// Configurações persistentes da plataforma (tabela configuracoes_plataforma). PURO: esquemas e padrões.
// Padrões seguros: serviços pagos DESLIGADOS e orçamento ZERO; voz aprovada (Kokoro pf_dora, 1,0×);
// Qwen local como IA padrão; SerpApi só quando configurada e com franquia confirmada; DuckDuckGo automático.
import { z } from "zod";

export const PROVEDORES_IA = [
  "ollama",
  "openai",
  "gemini",
  "anthropic",
] as const;
export type ProvedorIAConfig = (typeof PROVEDORES_IA)[number];
export const PROVEDORES_COM_CREDENCIAL = [
  "serpapi",
  "openai",
  "gemini",
  "anthropic",
] as const;
export type ProvedorComCredencial = (typeof PROVEDORES_COM_CREDENCIAL)[number];

const dinheiro = z.number().min(0).max(100_000);

export const esquemaOrcamento = z.object({
  /** Interruptor geral: sem ele, nenhuma chamada paga sai (mesmo com credencial e preço). */
  servicosPagos: z.boolean(),
  limiteDiarioUSD: dinheiro,
  limiteMensalUSD: dinheiro,
  limitePorSolicitacaoUSD: dinheiro,
});
export type Orcamento = z.infer<typeof esquemaOrcamento>;

export const esquemaPesquisa = z.object({
  /** Usar a SerpApi quando houver credencial e franquia confirmada. */
  serpapiAtiva: z.boolean(),
  mecanismoPreferido: z.enum(["google", "bing"]),
  /** Teto mensal autorizado pelo proprietário (null = a franquia gratuita do plano). */
  limiteMensalAutorizado: z.number().int().min(0).max(1_000_000).nullable(),
  /** DuckDuckGo como alternativa gratuita automática. */
  duckduckgoAutomatico: z.boolean(),
  /** Reaproveitar a mesma pesquisa (mesmo contexto) por este tempo. */
  cacheHoras: z.number().int().min(0).max(168),
  /** Máximo de consultas por tarefa de agente (o agente pode usar menos; nunca mais que o dele). */
  consultasPorTarefa: z.number().int().min(1).max(10).default(4),
});
export type ConfigPesquisa = z.infer<typeof esquemaPesquisa>;

export const esquemaPreco = z.object({
  provedor: z.enum(PROVEDORES_IA),
  modelo: z.string().min(1).max(120),
  entradaPorMilhaoUSD: dinheiro,
  saidaPorMilhaoUSD: dinheiro,
  cacheEntradaPorMilhaoUSD: dinheiro.nullable(),
  /** Fonte oficial (URL da tabela de preços do provedor). */
  fonte: z.string().url().max(500),
  versao: z.string().min(1).max(60),
  atualizadoEm: z.string().date(),
});
export type PrecoModelo = z.infer<typeof esquemaPreco>;

export const esquemaIA = z.object({
  /** Provedor das conversas. Só muda de fato se o provedor estiver liberado (ver politica-ia.ts). */
  provedorPadrao: z.enum(PROVEDORES_IA),
  modelos: z.object({
    openai: z.string().max(120),
    gemini: z.string().max(120),
    anthropic: z.string().max(120),
  }),
  /** Autorização explícita por provedor externo (não é autorização financeira: ver orçamento). */
  autorizados: z.object({
    openai: z.boolean(),
    gemini: z.boolean(),
    anthropic: z.boolean(),
  }),
  precos: z.array(esquemaPreco).max(50),
  /** Classes de dados que podem sair do servidor para um provedor externo ("sensivel" nunca). */
  dadosPermitidos: z
    .array(z.enum(["publico", "geral", "empresarial", "pessoal"]))
    .max(4)
    .default(["publico", "geral"]),
});
export type ConfigIA = z.infer<typeof esquemaIA>;

export const esquemaVoz = z.object({
  vozId: z.string().regex(/^[a-z]{2}_[a-z]+$/),
  velocidade: z.number().min(0.7).max(1.4),
});
export type ConfigVoz = z.infer<typeof esquemaVoz>;

export const VOZ_PADRAO: ConfigVoz = { vozId: "pf_dora", velocidade: 1 };

export const CONFIGURACOES = {
  orcamento: {
    esquema: esquemaOrcamento,
    padrao: {
      servicosPagos: false,
      limiteDiarioUSD: 0,
      limiteMensalUSD: 0,
      limitePorSolicitacaoUSD: 0,
    } satisfies Orcamento,
  },
  pesquisa: {
    esquema: esquemaPesquisa,
    padrao: {
      serpapiAtiva: true,
      mecanismoPreferido: "google",
      limiteMensalAutorizado: null,
      duckduckgoAutomatico: true,
      cacheHoras: 24,
      consultasPorTarefa: 4,
    } satisfies ConfigPesquisa,
  },
  ia: {
    esquema: esquemaIA,
    padrao: {
      provedorPadrao: "ollama",
      modelos: { openai: "", gemini: "", anthropic: "" },
      autorizados: { openai: false, gemini: false, anthropic: false },
      precos: [],
      dadosPermitidos: ["publico", "geral"],
    } satisfies ConfigIA,
  },
  voz: { esquema: esquemaVoz, padrao: VOZ_PADRAO },
} as const;
export type ChaveConfiguracao = keyof typeof CONFIGURACOES;
export type ValorConfiguracao<K extends ChaveConfiguracao> = z.infer<
  (typeof CONFIGURACOES)[K]["esquema"]
>;

/** Valor salvo validado; inválido ou ausente → padrão (nunca um valor inventado). */
export function lerValor<K extends ChaveConfiguracao>(
  chave: K,
  bruto: unknown,
): ValorConfiguracao<K> {
  const c = CONFIGURACOES[chave];
  const r = c.esquema.safeParse(bruto);
  return (r.success ? r.data : c.padrao) as ValorConfiguracao<K>;
}
