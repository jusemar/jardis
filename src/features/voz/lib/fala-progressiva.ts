import "server-only";

import { randomUUID } from "node:crypto";

import { SegmentadorFala } from "./segmentador-fala";
import { ErroVoz, type OpcoesVoz, sintetizar } from "./servico-voz";
import { limparParaFala } from "./tratamento-texto";

/** Evento enviado ao navegador (uma linha JSON por evento, formato NDJSON). */
export type EventoFluxo =
  /** `fluxo`: id desta resposta falada (o mesmo de cada evento "audio"); ausente quando não há fala. */
  | { tipo: "inicio"; conversaId?: string; fluxo?: string }
  | { tipo: "texto"; delta: string }
  /** Etapa interna (ex.: "Consultando o conhecimento…"), só para o indicador de estado. */
  | { tipo: "etapa"; detalhe: string }
  /**
   * Um segmento falado, em ordem (`indice` começa em 0). `texto` é exatamente o que foi sintetizado
   * (já limpo para a fala) e `fluxo` identifica a resposta: a interface descarta áudio de um fluxo
   * interrompido. Campos acrescentados em 2026-12-06; consumidores antigos podem ignorá-los.
   */
  | { tipo: "audio"; indice: number; wav: string; texto: string; fluxo: string }
  | { tipo: "audio-indisponivel" }
  | {
      tipo: "fim";
      mensagem?: unknown;
      metricas: Record<string, number | undefined>;
    }
  | { tipo: "erro"; erro: string };

/**
 * Fila de síntese em ORDEM: cada segmento de texto vira um WAV (Kokoro, local) assim que o
 * anterior termina. A fala começa no 1º segmento enquanto os seguintes são preparados.
 */
export class FilaDeFala {
  private segmentador = new SegmentadorFala();
  private cadeia: Promise<void> = Promise.resolve();
  private indice = 0;
  private falhou = false;
  /** Identificador desta resposta falada (enviado no "inicio" e em cada "audio"). */
  readonly id = randomUUID();
  primeiroAudioMs?: number;
  segmentos = 0;

  constructor(
    private enviar: (e: EventoFluxo) => void,
    private sinal: AbortSignal,
    private inicio = Date.now(),
    /** Voz configurada (opcional; ausente = padrão do executor). */
    private voz?: OpcoesVoz,
  ) {}

  /** Texto novo do modelo. */
  adicionar(delta: string) {
    for (const s of this.segmentador.adicionar(delta)) this.enfileirar(s);
  }

  /** Fim do texto; espera a última síntese. */
  async concluir() {
    for (const s of this.segmentador.finalizar()) this.enfileirar(s);
    await this.cadeia;
  }

  private enfileirar(texto: string) {
    const fala = limparParaFala(texto);
    if (!fala) return;
    const indice = this.indice++;
    this.cadeia = this.cadeia.then(async () => {
      if (this.sinal.aborted || this.falhou) return;
      try {
        const audio = await sintetizar(fala, this.sinal, this.voz);
        if (this.sinal.aborted) return;
        this.primeiroAudioMs ??= Date.now() - this.inicio;
        this.segmentos++;
        this.enviar({
          tipo: "audio",
          indice,
          wav: Buffer.from(audio).toString("base64"),
          texto: fala,
          fluxo: this.id,
        });
      } catch (erro) {
        if (this.sinal.aborted) return;
        // Voz fora do ar: o texto continua chegando; avisa uma vez e para de sintetizar.
        this.falhou = true;
        if (!(erro instanceof ErroVoz))
          console.error("[voz] síntese", (erro as Error).message);
        this.enviar({ tipo: "audio-indisponivel" });
      }
    });
  }
}

/** Resposta HTTP em NDJSON a partir de um produtor de eventos. */
export function respostaNdjson(
  produzir: (enviar: (e: EventoFluxo) => void) => Promise<void>,
) {
  const codificador = new TextEncoder();
  let fechado = false;
  const corpo = new ReadableStream<Uint8Array>({
    async start(controle) {
      const enviar = (e: EventoFluxo) => {
        if (fechado) return;
        try {
          controle.enqueue(codificador.encode(`${JSON.stringify(e)}\n`));
        } catch {
          fechado = true; // o navegador desconectou
        }
      };
      try {
        await produzir(enviar);
      } finally {
        if (!fechado) {
          fechado = true;
          try {
            controle.close();
          } catch {
            /* já fechado */
          }
        }
      }
    },
    cancel() {
      fechado = true;
    },
  });
  return new Response(corpo, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
