// Configurações persistentes da plataforma (tabela configuracoes_plataforma). PURO: esquemas e padrões.
// Padrões seguros: serviços pagos DESLIGADOS e orçamento ZERO; voz aprovada (Kokoro pf_dora, 1,0×);
// Qwen local como IA padrão; SerpApi só quando configurada e com franquia confirmada; DuckDuckGo automático.
import { z } from "zod";

export const PROVEDORES_IA = [
  "ollama",
  "openai",
  "vercel",
  "gemini",
  "anthropic",
] as const;
export type ProvedorIAConfig = (typeof PROVEDORES_IA)[number];
export const PROVEDORES_COM_CREDENCIAL = [
  "serpapi",
  "openai",
  "vercel",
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
  /**
   * Teto acumulado por TAREFA de agente (todas as chamadas pagas da tarefa somadas; conferido na reserva
   * atômica do PostgreSQL). Ausente nas configurações antigas → 0 = nenhuma tarefa paga.
   */
  limitePorTarefaUSD: dinheiro.default(0),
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

/**
 * Natureza da cobrança de um modelo (informativa e auditável). O Jardis NUNCA trata promoção ou crédito
 * como garantia: toda chamada externa reserva o preço registrado (positivo) no orçamento.
 */
export const MODALIDADES_COBRANCA = [
  "gratuidade_permanente",
  "franquia_renovavel",
  "credito_promocional",
  "credito_pre_pago",
  "consumo_pago",
] as const;
export type ModalidadeCobranca = (typeof MODALIDADES_COBRANCA)[number];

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
  /** Custo da ferramenta de pesquisa nativa do provedor (USD por 1.000 chamadas), quando houver. */
  pesquisaPorMilUSD: dinheiro.nullable().default(null),
  modalidade: z.enum(MODALIDADES_COBRANCA).default("consumo_pago"),
  /** Fim de promoção/crédito informado pela fonte (depois dele o preço deixa de valer → bloqueio). */
  validoAte: z.string().date().nullable().default(null),
});
export type PrecoModelo = z.infer<typeof esquemaPreco>;

export const esquemaIA = z.object({
  /** Provedor das conversas. Só muda de fato se o provedor estiver liberado (ver politica-ia.ts). */
  provedorPadrao: z.enum(PROVEDORES_IA),
  modelos: z.object({
    openai: z.string().max(120),
    vercel: z.string().max(120).default(""),
    gemini: z.string().max(120),
    anthropic: z.string().max(120),
  }),
  /** Autorização explícita por provedor externo (não é autorização financeira: ver orçamento). */
  autorizados: z.object({
    openai: z.boolean(),
    vercel: z.boolean().default(false),
    gemini: z.boolean(),
    anthropic: z.boolean(),
  }),
  precos: z.array(esquemaPreco).max(50),
  /** Classes de dados que podem sair do servidor para um provedor externo ("sensivel" nunca). */
  dadosPermitidos: z
    .array(z.enum(["publico", "geral", "empresarial", "pessoal"]))
    .max(4)
    .default(["publico", "geral"]),
  /**
   * Provedor selecionado bloqueado (credencial, preço, autorização, dados ou orçamento): usar o modelo
   * LOCAL (Qwen) no lugar? Desligado por padrão (2026-12-11, determinação do proprietário): sem
   * autorização explícita, nenhum outro modelo responde e o código explica o bloqueio.
   */
  alternativaLocal: z.boolean().default(false),
  /**
   * Esforço de raciocínio pedido ao provedor externo (Chat Completions: `reasoning_effort`). O Muse
   * Ember raciocina no máximo quando o campo é omitido (Meta), o que consome tokens e tempo na conversa.
   */
  esforcoRaciocinio: z
    .enum(["padrao", "minimal", "low", "medium", "high"])
    .default("low"),
});
export type ConfigIA = z.infer<typeof esquemaIA>;

export const esquemaVoz = z.object({
  vozId: z.string().regex(/^[a-z]{2}_[a-z]+$/),
  velocidade: z.number().min(0.7).max(1.4),
});
export type ConfigVoz = z.infer<typeof esquemaVoz>;

/** Provedores que podem responder às chamadas de um agente (adaptadores implementados). */
export const PROVEDORES_AGENTE = ["ollama", "openai", "vercel"] as const;
export type ProvedorAgente = (typeof PROVEDORES_AGENTE)[number];

/**
 * Inteligência e ferramenta de pesquisa de UM agente (independentes). Trocar o modelo nunca altera a
 * identidade, a ficha profissional, o conhecimento ou as permissões do agente: só quem gera as propostas.
 * Escolher um modelo pago NÃO é autorização financeira (orçamento, preço, credencial e autorização à parte).
 */
export const esquemaAgenteIA = z.object({
  provedor: z.enum(PROVEDORES_AGENTE).default("ollama"),
  /** Identificador exato do modelo no provedor (Gateway: "criador/modelo"). Vazio = padrão do provedor. */
  modelo: z.string().max(120).default(""),
  /** central = SerpApi (Google/Maps/Bing) + DuckDuckGo; openai_web_search = ferramenta oficial da OpenAI. */
  pesquisa: z.enum(["central", "openai_web_search"]).default("central"),
  /** Rota da OpenAI Web Search: API direta ou pelo Vercel AI Gateway (repasse da ferramenta nativa). */
  rotaPesquisa: z.enum(["openai", "vercel"]).default("openai"),
  /** Modelo da OpenAI Web Search (ex.: gpt-6-luna; no Gateway, openai/gpt-6-luna). */
  modeloPesquisa: z.string().max(120).default(""),
  /** Tamanho do contexto de pesquisa (custo × abrangência). */
  contextoPesquisa: z.enum(["low", "medium", "high"]).default("low"),
  /**
   * Bloqueio ou falha do modelo escolhido: "local" = segue com o Qwen local (gratuito); "nenhuma" = a
   * etapa segue só com a análise determinística. NUNCA cai para outro modelo pago.
   */
  alternativa: z.enum(["local", "nenhuma"]).default("local"),
  /** Teto do agente por tarefa (USD), além do teto global por tarefa. 0 = nenhuma chamada paga. */
  limitePorTarefaUSD: dinheiro.default(0),
});
export type AgenteIA = z.infer<typeof esquemaAgenteIA>;
export const AGENTE_IA_PADRAO: AgenteIA = esquemaAgenteIA.parse({});

export const esquemaAgentesIA = z.record(
  z.string().regex(/^[a-z0-9-]{2,60}$/),
  esquemaAgenteIA,
);
export type AgentesIA = z.infer<typeof esquemaAgentesIA>;

export const VOZ_PADRAO: ConfigVoz = { vozId: "pf_dora", velocidade: 1 };

export const CONFIGURACOES = {
  orcamento: {
    esquema: esquemaOrcamento,
    padrao: {
      servicosPagos: false,
      limiteDiarioUSD: 0,
      limiteMensalUSD: 0,
      limitePorSolicitacaoUSD: 0,
      limitePorTarefaUSD: 0,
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
      modelos: { openai: "", vercel: "", gemini: "", anthropic: "" },
      autorizados: {
        openai: false,
        vercel: false,
        gemini: false,
        anthropic: false,
      },
      precos: [],
      dadosPermitidos: ["publico", "geral"],
      alternativaLocal: false,
      esforcoRaciocinio: "low",
    } satisfies ConfigIA,
  },
  voz: { esquema: esquemaVoz, padrao: VOZ_PADRAO },
  /** Modelo e ferramenta de pesquisa por agente (slug → configuração). Padrão: todos no Qwen local. */
  agentes: { esquema: esquemaAgentesIA, padrao: {} as AgentesIA },
} as const;
export type ChaveConfiguracao = keyof typeof CONFIGURACOES;
export type ValorConfiguracao<K extends ChaveConfiguracao> = z.infer<
  (typeof CONFIGURACOES)[K]["esquema"]
>;

/** Valor salvo validado; inválido ou ausente → padrão (nunca um valor inventado). */
/** Configuração de IA de um agente (ausente → Qwen local + central de pesquisa). */
export function agenteIA(cfg: AgentesIA, slug: string): AgenteIA {
  return cfg[slug] ?? AGENTE_IA_PADRAO;
}

export function lerValor<K extends ChaveConfiguracao>(
  chave: K,
  bruto: unknown,
): ValorConfiguracao<K> {
  const c = CONFIGURACOES[chave];
  const r = c.esquema.safeParse(bruto);
  return (r.success ? r.data : c.padrao) as ValorConfiguracao<K>;
}
