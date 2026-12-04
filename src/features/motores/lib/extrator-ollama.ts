import "server-only";

import { z } from "zod";

import type {
  ExtratorConhecimento,
  PropostaRegistro,
} from "@/features/conhecimento/types/conhecimento";

// Extrator estruturado (Etapa 11): o modelo local PROPÕE dados comerciais de UMA mensagem do usuário
// em JSON validado por esquema (saída restrita por gramática no Ollama). Ele nunca grava nada: o código
// valida, ancora cada valor no texto, resolve a entidade e só então registra.
// Fala direto com o Ollama local porque o servidor do OpenJarvis não repassa JSON Schema (só "json").
const MODELO = process.env.JARDIS_MODELO_EXTRATOR ?? "qwen3.5:2b";
// MESMO tamanho de contexto do motor de conversa (OpenJarvis envia num_ctx = JARVIS_NUM_CTX, padrão
// 16384). Com valores diferentes o Ollama RECARREGA o modelo a cada troca (5–8 s medidos), duas vezes
// por turno com aprendizado: era a maior parte dos 13,6 s do primeiro aprendizado.
const NUM_CTX = Number(process.env.JARVIS_NUM_CTX ?? 16384) || 16384;

function urlOllama() {
  const url = process.env.JARDIS_OLLAMA_URL ?? "http://127.0.0.1:11434";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url))
    throw new Error("Ollama fora do localhost recusado.");
  return url;
}

const S = { type: ["string", "null"] };
const N = { type: ["number", "null"] };
const CAMPOS = {
  fornecedor: S,
  produto: S,
  preco_reais: N,
  preco_anterior_reais: N,
  pedido_minimo_unidades: N,
  prazo_entrega_dias: N,
  prazo_dias_uteis: { type: ["boolean", "null"] },
  condicao_pagamento: S,
  disponibilidade: S,
  telefone: S,
  email: S,
};
const ESQUEMA_JSON = {
  type: "object",
  properties: {
    registros: {
      type: "array",
      items: {
        type: "object",
        properties: CAMPOS,
        required: Object.keys(CAMPOS),
      },
    },
  },
  required: ["registros"],
};

const esquemaRegistro = z.object({
  fornecedor: z.string().nullable(),
  produto: z.string().nullable(),
  preco_reais: z.number().nullable(),
  preco_anterior_reais: z.number().nullable(),
  pedido_minimo_unidades: z.number().nullable(),
  prazo_entrega_dias: z.number().nullable(),
  prazo_dias_uteis: z.boolean().nullable(),
  condicao_pagamento: z.string().nullable(),
  disponibilidade: z.string().nullable(),
  telefone: z.string().nullable(),
  email: z.string().nullable(),
});
const esquemaSaida = z.object({ registros: z.array(esquemaRegistro).max(10) });

const INSTRUCOES = `Você extrai dados comerciais de UMA mensagem do usuário para um cadastro.
Regras: copie nomes de fornecedor e produto exatamente como escritos. Use null para o que não foi dito. Não invente.
Um registro por fornecedor+produto; use produto=null para dados gerais do fornecedor (contato, e-mail, telefone, pedido mínimo geral, pagamento). Correções ("na verdade ...") também são dados. Atualizações também são dados: "aumentou/baixou/mudou de X para Y" → preco_reais=Y e preco_anterior_reais=X; "o prazo agora é N dias" → prazo_entrega_dias=N.
Se a mensagem só pergunta algo, ou é hipótese/opinião ("acho", "talvez"), devolva registros vazia.`;

/** Remove o vocativo inicial ("Jardis, ...") que o modelo pequeno às vezes toma como nome de fornecedor. */
export function semVocativo(texto: string) {
  return texto
    .replace(/^\s*(ol[áa],?\s*|oi,?\s*)?jardis[\s,:;!.-]+/i, "")
    .trim();
}

export const extratorOllama: ExtratorConhecimento = {
  id: `ollama:${MODELO}`,
  async extrair(texto, sinal) {
    const r = await fetch(`${urlOllama()}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.any([sinal, AbortSignal.timeout(30_000)]),
      body: JSON.stringify({
        model: MODELO,
        stream: false,
        think: false,
        format: ESQUEMA_JSON,
        options: { temperature: 0, num_ctx: NUM_CTX },
        keep_alive: "10m",
        messages: [
          { role: "system", content: INSTRUCOES },
          { role: "user", content: semVocativo(texto) },
        ],
      }),
    });
    if (!r.ok) throw new Error(`Extrator: Ollama respondeu HTTP ${r.status}.`);
    const dados = (await r.json()) as { message?: { content?: string } };
    const saida = esquemaSaida.safeParse(
      JSON.parse(dados.message?.content ?? "{}"),
    );
    if (!saida.success) return [];
    return saida.data.registros as PropostaRegistro[];
  },
};
