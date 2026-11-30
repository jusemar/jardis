import "server-only";

import { z } from "zod";

import {
  ErroMotor,
  type MotorInteligencia,
  type PedidoConversa,
} from "../types/motor";

// Adaptador do OpenJarvis: fala com o EXECUTOR do Jardis (home própria, agente "simple",
// sem ferramentas, sem memória) pela API compatível com OpenAI. Só o servidor chama.
const MODELO = "qwen3.5:2b";
const PAPEIS = {
  sistema: "system",
  usuario: "user",
  assistente: "assistant",
} as const;

const esquemaResposta = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullable() }) }))
    .min(1),
});

function urlBase() {
  const url =
    process.env.JARDIS_MOTOR_OPENJARVIS_URL ?? "http://127.0.0.1:8740";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url))
    throw new Error("Motor fora do localhost recusado.");
  return url;
}

/** Remove raciocínio interno que alguns modelos devolvem (<think>…</think>). */
export function limparResposta(texto: string) {
  return texto.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

export const motorOpenJarvis: MotorInteligencia = {
  id: "openjarvis",
  nome: "OpenJarvis (executor do Jardis)",
  capacidades: ["conversar"],

  async verificarSaude() {
    try {
      const r = await fetch(`${urlBase()}/health`, {
        signal: AbortSignal.timeout(2500),
        cache: "no-store",
      });
      return r.ok
        ? { disponivel: true }
        : { disponivel: false, detalhe: `HTTP ${r.status}` };
    } catch {
      return { disponivel: false, detalhe: "sem resposta" };
    }
  },

  async conversar({ mensagens, sinal }: PedidoConversa) {
    const inicio = Date.now();
    let resposta: Response;
    try {
      resposta = await fetch(`${urlBase()}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODELO,
          stream: false,
          messages: mensagens.map((m) => ({
            role: PAPEIS[m.papel],
            content: m.conteudo,
          })),
        }),
        signal: sinal,
        cache: "no-store",
      });
    } catch (erro) {
      if (sinal.aborted) {
        const motivo =
          sinal.reason instanceof ErroMotor
            ? sinal.reason.codigo
            : "interrompido";
        throw new ErroMotor(
          motivo,
          motivo === "tempo_esgotado"
            ? "O motor demorou demais."
            : "Interrompido.",
        );
      }
      throw new ErroMotor(
        "indisponivel",
        `Motor indisponível: ${(erro as Error).message}`,
      );
    }
    if (!resposta.ok)
      throw new ErroMotor(
        "indisponivel",
        `Motor respondeu HTTP ${resposta.status}.`,
      );
    const dados = esquemaResposta.safeParse(
      await resposta.json().catch(() => null),
    );
    const texto = dados.success
      ? limparResposta(dados.data.choices[0].message.content ?? "")
      : "";
    if (!texto)
      throw new ErroMotor("resposta_invalida", "O motor não devolveu texto.");
    return { texto, modelo: MODELO, duracaoMs: Date.now() - inicio };
  },
};
