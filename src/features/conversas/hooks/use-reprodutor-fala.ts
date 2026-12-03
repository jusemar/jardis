"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Reprodução progressiva da fala com a Web Audio API:
 * - segmentos WAV chegam em ordem e são encadeados sem intervalo (o 1º toca enquanto os
 *   seguintes ainda são sintetizados);
 * - `parar()` corta na hora e descarta segmentos que ainda chegarem (sem sobreposição);
 * - `desbloquear()` cria/retoma o AudioContext num gesto do usuário (clique/tecla), exigência
 *   da política de reprodução automática do Chrome e do Edge.
 */
export function useReprodutorFala(eventos: {
  aoComecar: () => void;
  aoTerminar: (interrompida: boolean) => void;
}) {
  const [falando, setFalando] = useState(false);
  const contexto = useRef<AudioContext | null>(null);
  const fontes = useRef(new Set<AudioBufferSourceNode>());
  const proximoInicio = useRef(0);
  const geracao = useRef(0);
  const cadeia = useRef<Promise<void>>(Promise.resolve());
  const estado = useRef({ ativa: false, finalizada: false, comecou: false });
  const ev = useRef(eventos);
  ev.current = eventos;

  const desbloquear = useCallback(() => {
    if (!contexto.current || contexto.current.state === "closed")
      contexto.current = new AudioContext();
    if (contexto.current.state === "suspended") void contexto.current.resume();
    return contexto.current;
  }, []);

  const encerrarSeTerminou = useCallback(() => {
    const e = estado.current;
    if (e.ativa && e.finalizada && fontes.current.size === 0) {
      e.ativa = false;
      setFalando(false);
      ev.current.aoTerminar(false);
    }
  }, []);

  /** Começa uma nova fala (descarta qualquer outra em andamento). */
  const iniciar = useCallback(() => {
    geracao.current++;
    for (const f of fontes.current) {
      f.onended = null;
      f.stop();
    }
    fontes.current.clear();
    cadeia.current = Promise.resolve();
    proximoInicio.current = 0;
    estado.current = { ativa: true, finalizada: false, comecou: false };
    return geracao.current;
  }, []);

  /** Acrescenta um segmento (WAV em base64) da fala `id`. */
  const enfileirar = useCallback(
    (id: number, wavBase64: string) => {
      const ctx = desbloquear();
      cadeia.current = cadeia.current.then(async () => {
        if (id !== geracao.current) return;
        const bytes = Uint8Array.from(atob(wavBase64), (c) => c.charCodeAt(0));
        const buffer = await ctx
          .decodeAudioData(bytes.buffer)
          .catch(() => null);
        if (!buffer || id !== geracao.current) return;
        const fonte = ctx.createBufferSource();
        fonte.buffer = buffer;
        fonte.connect(ctx.destination);
        const quando = Math.max(ctx.currentTime + 0.03, proximoInicio.current);
        proximoInicio.current = quando + buffer.duration;
        fontes.current.add(fonte);
        fonte.onended = () => {
          fontes.current.delete(fonte);
          encerrarSeTerminou();
        };
        fonte.start(quando);
        if (!estado.current.comecou) {
          estado.current.comecou = true;
          setTimeout(
            () => {
              if (id !== geracao.current) return;
              setFalando(true);
              ev.current.aoComecar();
              window.dispatchEvent(
                new CustomEvent("jardis:audio-inicio", {
                  detail: { t: performance.now() },
                }),
              );
            },
            Math.max(0, (quando - ctx.currentTime) * 1000),
          );
        }
      });
    },
    [desbloquear, encerrarSeTerminou],
  );

  /** Não virão mais segmentos para a fala `id`. */
  const finalizar = useCallback(
    (id: number) => {
      cadeia.current = cadeia.current.then(() => {
        if (id !== geracao.current) return;
        estado.current.finalizada = true;
        encerrarSeTerminou();
      });
    },
    [encerrarSeTerminou],
  );

  /** Interrompe imediatamente (e descarta o que ainda chegar). */
  const parar = useCallback(() => {
    const estavaAtiva = estado.current.ativa;
    iniciar();
    estado.current.ativa = false;
    setFalando(false);
    if (estavaAtiva) ev.current.aoTerminar(true);
    return estavaAtiva;
  }, [iniciar]);

  useEffect(
    () => () => {
      geracao.current++;
      for (const f of fontes.current) f.stop();
      void contexto.current?.close();
    },
    [],
  );

  return { falando, desbloquear, iniciar, enfileirar, finalizar, parar };
}
