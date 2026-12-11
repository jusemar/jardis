// Modelos avaliados para os agentes do Jardis, com o que foi VERIFICADO na documentação oficial em
// 2026-12-11 (sem nenhuma chamada real). Catálogo informativo: NÃO habilita nada. Para um modelo pago
// responder, o proprietário ainda precisa cadastrar credencial, autorizar o provedor, registrar o preço
// (com fonte, versão e data) e liberar orçamento. Preço aqui é referência, nunca cobrança confirmada.
//
// Fontes (consultadas em 2026-12-11):
//   OpenAI  https://developers.openai.com/api/docs/models · /pricing · /guides/tools-web-search · /guides/your-data
//   Vercel  https://vercel.com/docs/ai-gateway (pricing, web-search, model-fallbacks, rest-api, zdr, faq)
//           https://vercel.com/ai-gateway/models (catálogo com preços)
//   Meta    https://dev.meta.ai/products/meta-model-api · /docs
//   Kimi    https://platform.kimi.ai/docs/models (antiga platform.moonshot.ai)

export type RotaModelo = "ollama" | "openai" | "vercel";

export type ModeloVerificado = {
  /** Identificador comparável (usado na avaliação). */
  chave: string;
  nome: string;
  fabricante: string;
  /** Identificador EXATO por rota (ausente = rota indisponível ou não implementada no Jardis). */
  ids: Partial<Record<RotaModelo, string>>;
  /** USD por 1M tokens (tabela padrão, contexto curto) — referência da fonte, não do faturamento. */
  preco?: {
    entrada: number;
    cacheEntrada: number | null;
    saida: number;
    fonte: string;
    observacao?: string;
  };
  contexto?: string;
  capacidades: string[];
  /** OpenAI Web Search (ferramenta nativa da OpenAI pela Responses API). */
  webSearchNativo: boolean;
  privacidade: string;
  situacao: string;
};

export const FONTE_PRECO_OPENAI =
  "https://developers.openai.com/api/docs/pricing";
export const FONTE_PRECO_GATEWAY = "https://vercel.com/ai-gateway/models";
/** Web search da OpenAI: US$ 10 por 1.000 chamadas + tokens do conteúdo pesquisado ao preço do modelo. */
export const WEB_SEARCH_OPENAI_POR_MIL_USD = 10;

export const MODELOS_VERIFICADOS: readonly ModeloVerificado[] = [
  {
    chave: "qwen",
    nome: "Qwen 3.5 2B (local)",
    fabricante: "Alibaba (pesos abertos), via Ollama",
    ids: { ollama: "qwen3.5:2b" },
    contexto: "16k configurado (JARVIS_NUM_CTX)",
    capacidades: [
      "JSON por esquema (Ollama format)",
      "sem ferramentas nativas",
    ],
    webSearchNativo: false,
    privacidade: "Processamento local: nada sai do computador.",
    situacao:
      "Ativo e padrão. Gratuito. Limitações de interpretação comprovadas nas Etapas 11–12.1.",
  },
  {
    chave: "luna",
    nome: "GPT-6 Luna",
    fabricante: "OpenAI",
    ids: { openai: "gpt-6-luna", vercel: "openai/gpt-6-luna" },
    preco: {
      entrada: 0.1,
      cacheEntrada: 0.01,
      saida: 0.5,
      fonte: FONTE_PRECO_OPENAI,
      observacao:
        "Mesmo preço no Gateway (openai/gpt-6-luna). Contexto longo (>272k): 0,20/0,02/0,75. Sem gratuidade.",
    },
    contexto: "1,05M tokens; saída até 128k; conhecimento até 2026-05-18",
    capacidades: [
      "Responses API",
      "funções",
      "web search",
      "raciocínio none…max",
    ],
    webSearchNativo: true,
    privacidade:
      "API não usada para treino (padrão desde 2023-03-01). Responses API guarda estado 30 dias salvo store=false (o Jardis envia store=false). ZDR só com aprovação da OpenAI; web search ao vivo não é coberta por BAA.",
    situacao:
      "Recomendado pela OpenAI para tarefas focadas e de alto volume. Adaptador pronto (direto e Gateway); nenhuma chamada real feita.",
  },
  {
    chave: "terra",
    nome: "GPT-6.1 Terra",
    fabricante: "OpenAI",
    ids: { openai: "gpt-6.1-terra", vercel: "openai/gpt-6.1-terra" },
    preco: {
      entrada: 1,
      cacheEntrada: 0.05,
      saida: 5,
      fonte: FONTE_PRECO_OPENAI,
    },
    contexto: "1,05M tokens; saída até 128k",
    capacidades: ["Responses API", "funções", "web search"],
    webSearchNativo: true,
    privacidade: "Igual ao Luna (mesma API).",
    situacao:
      "10× o preço do Luna. Só se o Luna se mostrar insuficiente nos resultados.",
  },
  {
    chave: "sol",
    nome: "GPT-6.2 Sol",
    fabricante: "OpenAI",
    ids: { openai: "gpt-6.2-sol", vercel: "openai/gpt-6.2-sol" },
    preco: {
      entrada: 2,
      cacheEntrada: 0.1,
      saida: 10,
      fonte: FONTE_PRECO_OPENAI,
    },
    contexto: "1,05M tokens; saída até 128k; raciocínio low…max (sem none)",
    capacidades: ["Responses API", "funções", "web search"],
    webSearchNativo: true,
    privacidade: "Igual ao Luna (mesma API).",
    situacao: "20× o preço do Luna. Fora da primeira avaliação paga.",
  },
  {
    chave: "muse-ember",
    nome: "Muse Ember 1.1",
    fabricante: "Meta",
    ids: { vercel: "meta/muse-ember-1.1" },
    preco: {
      entrada: 0.07,
      cacheEntrada: 0.002,
      saida: 0.35,
      fonte: "https://dev.meta.ai/products/meta-model-api",
      observacao:
        "Preço da API direta da Meta. O catálogo do Gateway exibia “Free” em 2026-12-11, sem data de término publicada: tratado como promoção não garantida (a reserva usa o preço da Meta).",
    },
    contexto: "1M tokens",
    capacidades: [
      "chamadas de ferramentas",
      "respostas estruturadas",
      "raciocínio minimal…max",
    ],
    webSearchNativo: false,
    privacidade:
      "Gateway: Meta listada com ZDR e sem treino (exceto modelos “contributor”, que não usamos). ZDR por pedido exige créditos pagos.",
    situacao:
      "Viável pelo Gateway (contrato compartilhado). API direta da Meta (api.meta.ai/v1) não implementada: sem vantagem comprovada.",
  },
  {
    chave: "kimi",
    nome: "Kimi K2.6",
    fabricante: "Moonshot AI",
    ids: { vercel: "moonshotai/kimi-k2.6" },
    preco: {
      entrada: 0.75,
      cacheEntrada: null,
      saida: 3.4,
      fonte: FONTE_PRECO_GATEWAY,
      observacao: "Preço de cache não publicado no Gateway.",
    },
    contexto: "262.144 tokens",
    capacidades: [
      "chamadas de ferramentas (sem metadados detalhados no Gateway)",
    ],
    webSearchNativo: false,
    privacidade:
      "Gateway: ZDR disponível por provedor. A política da plataforma Kimi permite treino com o conteúdo do usuário salvo pedido de exclusão: API direta NÃO recomendada.",
    situacao:
      "Na API direta, K2.6 está entre os modelos descontinuados (só para contas antigas; fim previsto no fim de dez/2026). Só pelo Gateway; 7,5× o preço do Luna na entrada.",
  },
];
