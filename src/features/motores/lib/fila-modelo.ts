import "server-only";

// Coordenação do modelo local (Etapa 12.1). Um único modelo na GPU (Qwen 3.5 2B) atende a conversa, a
// voz e os agentes: "agentes simultâneos" não significam várias instâncias do modelo.
// - A conversa (texto e voz) tem PRIORIDADE: enquanto houver turno ativo, nenhuma chamada de agente começa.
// - Agentes fazem UMA chamada por vez (fila FIFO no processo do servidor).
// - Mesmo modelo e mesmo num_ctx da conversa: o Ollama não recarrega o modelo (5–8 s medidos na Etapa 11).
// O estado fica em globalThis para sobreviver a módulos duplicados pelo Next.js.

type EstadoFila = {
  conversasAtivas: number;
  fila: Array<() => void>;
  agenteOcupado: boolean;
};

const g = globalThis as unknown as { __jardisFilaModelo?: EstadoFila };
function estado(): EstadoFila {
  g.__jardisFilaModelo ??= {
    conversasAtivas: 0,
    fila: [],
    agenteOcupado: false,
  };
  return g.__jardisFilaModelo;
}

/** Marca um turno de conversa em andamento; devolve a função que o encerra (chamar sempre, em finally). */
export function iniciarTurnoDeConversa(): () => void {
  const e = estado();
  e.conversasAtivas++;
  let encerrado = false;
  return () => {
    if (encerrado) return;
    encerrado = true;
    e.conversasAtivas = Math.max(0, e.conversasAtivas - 1);
  };
}

export function situacaoDaFila() {
  const e = estado();
  return {
    conversasAtivas: e.conversasAtivas,
    agenteOcupado: e.agenteOcupado,
    aguardando: e.fila.length,
  };
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Executa `fn` (uma chamada de modelo de um agente) na vez do agente: espera a conversa terminar
 * (no máximo `esperaMaxMs`, para não travar a tarefa para sempre) e a vez na fila dos agentes.
 */
export async function naVezDoAgente<T>(
  fn: () => Promise<T>,
  opcoes: { sinal?: AbortSignal; esperaMaxMs?: number } = {},
): Promise<T> {
  const e = estado();
  if (e.agenteOcupado) await new Promise<void>((ok) => e.fila.push(ok));
  e.agenteOcupado = true;
  try {
    const limite = Date.now() + (opcoes.esperaMaxMs ?? 60_000);
    while (e.conversasAtivas > 0 && Date.now() < limite) {
      if (opcoes.sinal?.aborted) throw new Error("cancelada");
      await espera(250);
    }
    return await fn();
  } finally {
    const proximo = e.fila.shift();
    if (proximo) proximo();
    else e.agenteOcupado = false;
  }
}

// ---------------------------------------------------------------------------------------------------
// Cliente de modelo local para agentes: JSON restrito por esquema, validado pelo chamador (Zod).

export const MODELO_LOCAL_AGENTES =
  process.env.JARDIS_MODELO_MOTOR ?? "qwen3.5:2b";
const NUM_CTX = Number(process.env.JARVIS_NUM_CTX ?? 16384) || 16384;

function urlOllama() {
  const url = process.env.JARDIS_OLLAMA_URL ?? "http://127.0.0.1:11434";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url))
    throw new Error("Ollama fora do localhost recusado.");
  return url;
}

/** Uma chamada JSON ao modelo local, na vez do agente. Nunca é paga e nunca cai para outro provedor. */
export async function modeloLocalJSON(p: {
  instrucoes: string;
  entrada: string;
  esquema: object;
  sinal?: AbortSignal;
  modelo?: string;
}): Promise<{ saida: unknown; modelo: string; ms: number }> {
  const modelo = p.modelo ?? MODELO_LOCAL_AGENTES;
  // Testes de persistência desligam o modelo (resultado determinístico); o agente registra a falha.
  if (process.env.JARDIS_AGENTES_MODELO === "desligado")
    throw new Error("modelo local desligado para agentes nesta execução");
  return naVezDoAgente(
    async () => {
      const t0 = Date.now();
      const r = await fetch(`${urlOllama()}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal: AbortSignal.any([
          ...(p.sinal ? [p.sinal] : []),
          AbortSignal.timeout(45_000),
        ]),
        body: JSON.stringify({
          model: modelo,
          stream: false,
          think: false,
          format: p.esquema,
          options: { temperature: 0, num_ctx: NUM_CTX },
          keep_alive: "10m",
          messages: [
            { role: "system", content: p.instrucoes },
            { role: "user", content: p.entrada },
          ],
        }),
      });
      if (!r.ok) throw new Error(`Modelo local respondeu HTTP ${r.status}.`);
      const dados = (await r.json()) as { message?: { content?: string } };
      let saida: unknown = null;
      try {
        saida = JSON.parse(dados.message?.content ?? "null");
      } catch {
        saida = null;
      }
      return { saida, modelo, ms: Date.now() - t0 };
    },
    { sinal: p.sinal },
  );
}
