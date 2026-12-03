import "server-only";

import { z } from "zod";

import {
  ErroMotor,
  type MotorInteligencia,
  type PedidoConversa,
} from "../types/motor";

// Adaptador do OpenJarvis: fala com o EXECUTOR do Jardis (home própria, agente "simple",
// sem ferramentas, sem memória, sem traces) pela API compatível com OpenAI. Só o servidor chama.
// Com "stream: true" e o agente "simple", o OpenJarvis usa o caminho nativo de streaming
// direto do motor (tokens chegam conforme são gerados, sem executar ferramentas).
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
const esquemaPedaco = z.object({
  choices: z.array(
    z.object({
      delta: z.object({ content: z.string().nullable().optional() }).optional(),
    }),
  ),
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

function corpo({ mensagens, opcoes }: PedidoConversa, stream: boolean) {
  return JSON.stringify({
    model: MODELO,
    stream,
    ...(opcoes?.temperatura !== undefined && {
      temperature: opcoes.temperatura,
    }),
    ...(opcoes?.maxTokens !== undefined && { max_tokens: opcoes.maxTokens }),
    messages: mensagens.map((m) => ({
      role: PAPEIS[m.papel],
      content: m.conteudo,
    })),
  });
}

async function chamar(pedido: PedidoConversa, stream: boolean) {
  try {
    const r = await fetch(`${urlBase()}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: corpo(pedido, stream),
      signal: pedido.sinal,
      cache: "no-store",
    });
    if (!r.ok)
      throw new ErroMotor("indisponivel", `Motor respondeu HTTP ${r.status}.`);
    return r;
  } catch (erro) {
    throw traduzirErro(erro, pedido.sinal);
  }
}

function traduzirErro(erro: unknown, sinal: AbortSignal) {
  if (erro instanceof ErroMotor) return erro;
  if (sinal.aborted) {
    const motivo =
      sinal.reason instanceof ErroMotor ? sinal.reason.codigo : "interrompido";
    return new ErroMotor(
      motivo,
      motivo === "tempo_esgotado" ? "O motor demorou demais." : "Interrompido.",
    );
  }
  return new ErroMotor(
    "indisponivel",
    `Motor indisponível: ${(erro as Error).message}`,
  );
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

  async conversar(pedido) {
    const inicio = Date.now();
    const resposta = await chamar(pedido, false);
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

  async *conversarEmFluxo(pedido) {
    const resposta = await chamar(pedido, true);
    if (!resposta.body)
      throw new ErroMotor(
        "resposta_invalida",
        "O motor não devolveu um fluxo.",
      );
    const leitor = resposta.body.getReader();
    const decodificador = new TextDecoder();
    let pendente = "";
    let dentroDePensamento = false;
    try {
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        pendente += decodificador.decode(value, { stream: true });
        const linhas = pendente.split("\n");
        pendente = linhas.pop() ?? "";
        for (const linha of linhas) {
          const dado = linha.trim();
          if (!dado.startsWith("data:")) continue;
          const conteudo = dado.slice(5).trim();
          if (conteudo === "[DONE]") return;
          const pedaco = esquemaPedaco.safeParse(JSON.parse(conteudo));
          let texto = pedaco.success
            ? (pedaco.data.choices[0]?.delta?.content ?? "")
            : "";
          // Descarta raciocínio interno (<think>…</think>) também no fluxo.
          if (texto.includes("<think>")) dentroDePensamento = true;
          if (dentroDePensamento) {
            if (!texto.includes("</think>")) continue;
            texto = texto.split("</think>").pop() ?? "";
            dentroDePensamento = false;
          }
          if (texto) yield texto;
        }
      }
    } catch (erro) {
      throw traduzirErro(erro, pedido.sinal);
    } finally {
      leitor.releaseLock();
    }
  },

  async aquecer() {
    // Pedido mínimo: carrega o modelo na GPU (o Ollama o mantém por alguns minutos).
    await chamar(
      {
        mensagens: [{ papel: "usuario", conteudo: "ok" }],
        sinal: AbortSignal.timeout(60_000),
        opcoes: { maxTokens: 1, temperatura: 0 },
      },
      false,
    ).then((r) => r.body?.cancel());
  },
};
