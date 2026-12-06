"use client";

/*! Reprodução e medição adaptadas de web/index.html de Matheus Tilli (MIT).
 * Licença completa em /licencas/esfera-matheus.txt. A origem dos segmentos é o fluxo do Jardis. */
import { useCallback, useEffect, useRef, useState } from "react";

type Saida = {
  ctx: AudioContext;
  medidor: AnalyserNode;
  amostras: Uint8Array<ArrayBuffer>;
  fontes: Set<AudioBufferSourceNode>;
  fila: Promise<void>;
  proximo: number;
  finalizada: boolean;
  comecou: boolean;
};

export function useSaidaVoz(eventos: {
  aoTerminar: () => void;
  aoErro: () => void;
}) {
  const atual = useRef<Saida | null>(null);
  const callbacks = useRef(eventos);
  callbacks.current = eventos;
  const [falando, setFalando] = useState(false);

  const parar = useCallback(() => {
    const saida = atual.current;
    if (!saida) return;
    atual.current = null;
    for (const fonte of saida.fontes) {
      fonte.onended = null;
      fonte.stop();
      fonte.disconnect();
    }
    saida.medidor.disconnect();
    void saida.ctx.close().catch(() => undefined);
    setFalando(false);
  }, []);
  useEffect(() => parar, [parar]);

  // Gesto explícito do microfone. O medidor observa apenas a saída de voz sintetizada.
  function desbloquear() {
    parar();
    const ctx = new AudioContext();
    const medidor = ctx.createAnalyser();
    medidor.fftSize = 1024;
    medidor.connect(ctx.destination);
    const saida: Saida = {
      ctx,
      medidor,
      amostras: new Uint8Array(1024),
      fontes: new Set(),
      fila: Promise.resolve(),
      proximo: 0,
      finalizada: false,
      comecou: false,
    };
    atual.current = saida;
    void ctx.resume().catch(() => {
      if (atual.current === saida) callbacks.current.aoErro();
    });
  }

  function concluirSeVazia(saida: Saida) {
    if (atual.current !== saida || !saida.finalizada || saida.fontes.size)
      return;
    parar();
    callbacks.current.aoTerminar();
  }

  function enfileirar(wav: string) {
    const saida = atual.current;
    if (!saida) return;
    saida.fila = saida.fila
      .then(async () => {
        if (atual.current !== saida) return;
        const bytes = Uint8Array.from(atob(wav), (c) => c.charCodeAt(0));
        const buffer = await saida.ctx.decodeAudioData(bytes.buffer);
        if (atual.current !== saida) return;
        if (saida.ctx.state !== "running")
          throw new Error("Reprodução suspensa");
        const fonte = saida.ctx.createBufferSource();
        fonte.buffer = buffer;
        fonte.connect(saida.medidor);
        saida.fontes.add(fonte);
        fonte.onended = () => {
          fonte.disconnect();
          saida.fontes.delete(fonte);
          concluirSeVazia(saida);
        };
        const quando = Math.max(saida.ctx.currentTime, saida.proximo);
        saida.proximo = quando + buffer.duration;
        fonte.start(quando);
        if (!saida.comecou) {
          saida.comecou = true;
          setFalando(true);
          window.dispatchEvent(
            new CustomEvent("jardis:audio-inicio", {
              detail: { t: performance.now() },
            }),
          );
        }
      })
      .catch(() => {
        if (atual.current === saida) {
          parar();
          callbacks.current.aoErro();
        }
      });
  }

  function finalizar() {
    const saida = atual.current;
    if (!saida) return;
    void saida.fila.then(() => {
      saida.finalizada = true;
      concluirSeVazia(saida);
    });
  }

  const nivelSaida = useCallback(() => {
    const saida = atual.current;
    if (!saida?.comecou) return 0;
    saida.medidor.getByteTimeDomainData(saida.amostras);
    let soma = 0;
    for (const v of saida.amostras) soma += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(soma / saida.amostras.length) * 4.5);
  }, []);

  return { falando, desbloquear, parar, enfileirar, finalizar, nivelSaida };
}
