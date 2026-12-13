// Cliente ÚNICO para provedores com API compatível com OpenAI (chat/completions): o executor
// OpenJarvis local (Ollama) e, no futuro, a OpenAI e outros. Cada provedor é só uma configuração:
// URL, modelo, cabeçalhos e o PORTÃO de autorização chamado antes de qualquer envio.
// Sem "server-only" aqui para que os contratos sejam validados com simuladores (fetch injetado);
// as instâncias reais (motor-openjarvis.ts, motor-openai.ts) são só do servidor.
import { z, type ZodType } from "zod";

import {
  type CapacidadeMotor,
  detalheDoErro,
  type DiagnosticoFluxo,
  ErroMotor,
  type MotorInteligencia,
  type PedidoConversa,
  type ProvedorIA,
  type RespostaConversa,
  type UsoTokens,
} from "../types/motor";
import { mascarar } from "./envio-minimo";

export type ConfigCompativelOpenAI = {
  id: string;
  nome: string;
  provedor: ProvedorIA;
  modelo: string;
  local: boolean;
  pago: boolean;
  capacidades: readonly CapacidadeMotor[];
  urlBase: () => string;
  /** Cabeçalhos extras (ex.: credencial lida do ambiente do servidor; nunca do navegador). */
  cabecalhos?: () => Record<string, string>;
  /** Portão chamado ANTES de qualquer envio (autorização, limites, credencial). Lança ErroMotor. */
  autorizar?: () => void;
  /** Caminho de saúde (OpenJarvis: /health; OpenAI: /v1/models). */
  caminhoSaude?: string;
  /** Caminho do chat (padrão /v1/chat/completions; outros provedores compatíveis usam outro). */
  caminhoChat?: string;
  /** Pede ao provedor o uso de tokens no fim do fluxo (stream_options.include_usage). */
  usoNoFluxo?: boolean;
  /** Campos extras do corpo, enviados como estão (ex.: `reasoning_effort` do provedor externo). */
  extrasCorpo?: Record<string, unknown>;
  /** Simulador nos testes. */
  buscar?: typeof fetch;
};

const esquemaResposta = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullable() }) }))
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number(),
      completion_tokens: z.number(),
      prompt_tokens_details: z
        .object({ cached_tokens: z.number().optional() })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});
const esquemaPedaco = z.object({
  id: z.string().optional(),
  choices: z.array(
    z.object({
      delta: z
        .object({
          content: z.string().nullable().optional(),
          // Raciocínio em campo separado: só contamos tamanho, nunca guardamos o conteúdo.
          reasoning: z.string().nullable().optional(),
          reasoning_content: z.string().nullable().optional(),
        })
        .optional(),
      finish_reason: z.string().nullable().optional(),
    }),
  ),
  usage: esquemaResposta.shape.usage,
});

function usoDe(
  u: z.infer<typeof esquemaResposta>["usage"],
): UsoTokens | undefined {
  if (!u) return undefined;
  const cache = u.prompt_tokens_details?.cached_tokens;
  return {
    entrada: u.prompt_tokens,
    saida: u.completion_tokens,
    ...(cache !== undefined && { cache }),
  };
}

const PAPEIS = {
  sistema: "system",
  usuario: "user",
  assistente: "assistant",
} as const;

/** Remove raciocínio interno que alguns modelos devolvem (<think>…</think>). */
export function limparResposta(texto: string) {
  return texto.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

/**
 * Filtro de blocos <think>…</think> no fluxo: preserva o texto ANTES e DEPOIS do bloco e
 * reconhece as tags mesmo divididas entre trechos (ex.: "<thi" + "nk>"). Um sufixo que pode
 * ser o começo de uma tag fica retido até o próximo trecho; no fim do fluxo, fora de um bloco,
 * ele é texto visível e é entregue.
 */
export function criarFiltroThink() {
  let dentro = false;
  let retido = "";
  const ABRE = "<think>";
  const FECHA = "</think>";
  function processar(trecho: string, fim = false): string {
    let dados = retido + trecho;
    retido = "";
    let saida = "";
    for (;;) {
      const tag = dentro ? FECHA : ABRE;
      const i = dados.indexOf(tag);
      if (i >= 0) {
        if (!dentro) saida += dados.slice(0, i);
        dados = dados.slice(i + tag.length);
        dentro = !dentro;
        continue;
      }
      // Sem tag completa: retém o maior sufixo que pode ser o início da tag.
      let reter = 0;
      if (!fim)
        for (let n = Math.min(tag.length - 1, dados.length); n > 0; n--)
          if (tag.startsWith(dados.slice(-n))) {
            reter = n;
            break;
          }
      if (!dentro) saida += dados.slice(0, dados.length - reter);
      retido = reter ? dados.slice(-reter) : "";
      return saida;
    }
  }
  return {
    adicionar: (trecho: string) => processar(trecho),
    concluir: () => processar("", true),
  };
}

export function criarMotorCompativelOpenAI(
  c: ConfigCompativelOpenAI,
): MotorInteligencia & {
  conversarEstruturado<T>(
    pedido: PedidoConversa,
    esquema: ZodType<T>,
  ): Promise<{ dados: T; resposta: RespostaConversa }>;
} {
  const buscar = c.buscar ?? fetch;

  function corpo(
    { mensagens, opcoes }: PedidoConversa,
    stream: boolean,
    json = false,
  ) {
    return JSON.stringify({
      model: c.modelo,
      stream,
      ...(opcoes?.temperatura !== undefined && {
        temperature: opcoes.temperatura,
      }),
      ...(opcoes?.maxTokens !== undefined && { max_tokens: opcoes.maxTokens }),
      ...(json && { response_format: { type: "json_object" } }),
      ...c.extrasCorpo,
      ...(stream &&
        c.usoNoFluxo && { stream_options: { include_usage: true } }),
      messages: mensagens.map((m) => ({
        role: PAPEIS[m.papel],
        content: m.conteudo,
      })),
    });
  }

  function traduzirErro(erro: unknown, sinal: AbortSignal) {
    if (erro instanceof ErroMotor) return erro;
    if (sinal.aborted) {
      const motivo =
        sinal.reason instanceof ErroMotor
          ? sinal.reason.codigo
          : "interrompido";
      return new ErroMotor(
        motivo,
        motivo === "tempo_esgotado"
          ? "O motor demorou demais."
          : "Interrompido.",
      );
    }
    return new ErroMotor(
      "indisponivel",
      `Motor indisponível: ${(erro as Error).message}`,
    );
  }

  async function chamar(pedido: PedidoConversa, stream: boolean, json = false) {
    // O portão vem antes de montar o pedido: sem autorização, nada sai do servidor.
    c.autorizar?.();
    try {
      const r = await buscar(
        `${c.urlBase()}${c.caminhoChat ?? "/v1/chat/completions"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...c.cabecalhos?.() },
          body: corpo(pedido, stream, json),
          signal: pedido.sinal,
          cache: "no-store",
        },
      );
      if (!r.ok)
        throw new ErroMotor(
          r.status === 429 ? "limite_atingido" : "indisponivel",
          `Motor respondeu HTTP ${r.status}.`,
          await detalheDoErro(r, mascarar),
        );
      return r;
    } catch (erro) {
      throw traduzirErro(erro, pedido.sinal);
    }
  }

  async function conversar(
    pedido: PedidoConversa,
    json = false,
  ): Promise<RespostaConversa> {
    const inicio = Date.now();
    const resposta = await chamar(pedido, false, json);
    const dados = esquemaResposta.safeParse(
      await resposta.json().catch(() => null),
    );
    const texto = dados.success
      ? limparResposta(dados.data.choices[0].message.content ?? "")
      : "";
    if (!texto)
      throw new ErroMotor("resposta_invalida", "O motor não devolveu texto.");
    const uso = dados.success ? usoDe(dados.data.usage) : undefined;
    if (uso) pedido.aoUso?.(uso);
    return {
      texto,
      modelo: c.modelo,
      provedor: c.provedor,
      duracaoMs: Date.now() - inicio,
      ...(uso && { uso }),
    };
  }

  return {
    id: c.id,
    nome: c.nome,
    provedor: c.provedor,
    modelo: c.modelo,
    local: c.local,
    pago: c.pago,
    capacidades: c.capacidades,

    async verificarSaude() {
      try {
        c.autorizar?.();
      } catch (erro) {
        return { disponivel: false, detalhe: (erro as ErroMotor).codigo };
      }
      try {
        const r = await buscar(`${c.urlBase()}${c.caminhoSaude ?? "/health"}`, {
          headers: c.cabecalhos?.(),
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

    conversar: (pedido) => conversar(pedido),

    /** Resposta estruturada (JSON validado por Zod); inválida → erro, nunca dado inventado. */
    async conversarEstruturado<T>(pedido: PedidoConversa, esquema: ZodType<T>) {
      const resposta = await conversar(pedido, true);
      let bruto: unknown;
      try {
        bruto = JSON.parse(resposta.texto);
      } catch {
        throw new ErroMotor("resposta_invalida", "JSON inválido do motor.");
      }
      const validado = esquema.safeParse(bruto);
      if (!validado.success)
        throw new ErroMotor("resposta_invalida", "JSON fora do contrato.");
      return { dados: validado.data, resposta };
    },

    async *conversarEmFluxo(pedido) {
      // Diagnóstico sem conteúdo: só indicadores e contagens (ver DiagnosticoFluxo).
      const diagnostico: DiagnosticoFluxo = {
        recebeuDone: false,
        eventos: 0,
        eventosInvalidos: 0,
        pedacosTextoVisivel: 0,
        caracteresTextoVisivel: 0,
        pedacosTextoAproveitado: 0,
        caracteresTextoAproveitado: 0,
        pedacosRaciocinio: 0,
        caracteresRaciocinio: 0,
      };
      let leitor: ReadableStreamDefaultReader<Uint8Array> | undefined;
      try {
        const resposta = await chamar(pedido, true);
        diagnostico.statusHttp = resposta.status;
        const idCabecalho =
          resposta.headers.get("x-request-id") ??
          resposta.headers.get("x-vercel-id");
        if (idCabecalho) diagnostico.idRequisicao = idCabecalho.slice(0, 120);
        if (!resposta.body)
          throw new ErroMotor(
            "resposta_invalida",
            "O motor não devolveu um fluxo.",
          );
        leitor = resposta.body.getReader();
        const decodificador = new TextDecoder();
        let pendente = "";
        const filtroThink = criarFiltroThink();
        let fluxoEncerrado = false;
        // [DONE] encerra na hora: não espera o provedor fechar a conexão.
        while (!fluxoEncerrado) {
          const { done, value } = await leitor.read();
          if (done) break;
          pendente += decodificador.decode(value, { stream: true });
          const linhas = pendente.split("\n");
          pendente = linhas.pop() ?? "";
          for (const linha of linhas) {
            const dado = linha.trim();
            if (!dado.startsWith("data:")) continue;
            const conteudo = dado.slice(5).trim();
            if (conteudo === "[DONE]") {
              diagnostico.recebeuDone = true;
              fluxoEncerrado = true;
              break;
            }
            diagnostico.eventos++;
            let bruto: unknown;
            try {
              bruto = JSON.parse(conteudo);
            } catch {
              diagnostico.eventosInvalidos++;
              continue;
            }
            const pedaco = esquemaPedaco.safeParse(bruto);
            if (!pedaco.success) {
              diagnostico.eventosInvalidos++;
              continue;
            }
            if (pedaco.data.id && !diagnostico.idRequisicao)
              diagnostico.idRequisicao = pedaco.data.id.slice(0, 120);
            const escolha = pedaco.data.choices[0];
            if (escolha?.finish_reason)
              diagnostico.motivoTermino = escolha.finish_reason.slice(0, 80);
            const uso = usoDe(pedaco.data.usage);
            if (uso) pedido.aoUso?.(uso);
            const raciocinio =
              escolha?.delta?.reasoning ?? escolha?.delta?.reasoning_content;
            if (raciocinio) {
              diagnostico.pedacosRaciocinio++;
              diagnostico.caracteresRaciocinio += raciocinio.length;
            }
            const brutoTexto = escolha?.delta?.content ?? "";
            if (brutoTexto) {
              diagnostico.pedacosTextoVisivel++;
              diagnostico.caracteresTextoVisivel += brutoTexto.length;
            }
            // Descarta raciocínio interno (<think>…</think>), preservando antes/depois.
            const texto = filtroThink.adicionar(brutoTexto);
            if (texto) {
              diagnostico.pedacosTextoAproveitado++;
              diagnostico.caracteresTextoAproveitado += texto.length;
              yield texto;
            }
          }
        }
        const resto = filtroThink.concluir();
        if (resto) {
          diagnostico.pedacosTextoAproveitado++;
          diagnostico.caracteresTextoAproveitado += resto.length;
          yield resto;
        }
        // Evento ilegível: a resposta pode estar incompleta; nunca vira "completa".
        if (diagnostico.eventosInvalidos > 0)
          throw new ErroMotor(
            "resposta_invalida",
            "O fluxo do motor teve eventos ilegíveis; a resposta pode estar incompleta.",
          );
      } catch (erro) {
        throw traduzirErro(erro, pedido.sinal);
      } finally {
        leitor?.releaseLock();
        pedido.aoDiagnosticoFluxo?.(diagnostico);
      }
    },

    async aquecer() {
      // Só para modelos locais: carrega o modelo na GPU. Provedor pago nunca é "aquecido" (custo).
      if (!c.local) return;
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
}
