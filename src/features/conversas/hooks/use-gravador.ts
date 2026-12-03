"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Detecção de fala por energia (VAD simples, no navegador, sem bibliotecas externas):
// calibra o ruído do ambiente, só considera fala o que fica acima do limiar por tempo suficiente
// e encerra sozinho após um silêncio. A gravação começa no clique (o início da frase nunca é
// cortado) e o silêncio final é mantido (o fim também não).
const QUADRO_MS = 50;
const CALIBRACAO_MS = 300;
const FALA_MINIMA_MS = 350; // abaixo disso é estalo, tosse ou ruído
const ESPERA_MAXIMA_MS = 8000; // modo automático: sem fala nesse tempo → encerra em silêncio, sem erro
const DURACAO_MAXIMA_MS = 60_000;

export type ModoGravacao = "automatico" | "manual";
export type EstadoGravador = "parado" | "aguardando" | "captando";

export function useGravador(eventos: {
  aoFala: (audio: Blob) => void;
  aoSilencio: () => void;
  aoErro: (mensagem: string) => void;
}) {
  const [estado, setEstado] = useState<EstadoGravador>("parado");
  const [nivel, setNivel] = useState(0);
  const sessao = useRef<{ encerrar: (enviar: boolean) => void } | null>(null);
  /** Abertura do microfone em andamento (getUserMedia ainda não respondeu). */
  const abrindo = useRef<{ cancelado: boolean } | null>(null);
  const ev = useRef(eventos);
  ev.current = eventos;

  /**
   * `silencioFinalMs`: pausa que encerra a fala no modo automático (preferência do usuário:
   * 0,8 s a 5 s; padrão 2 s). No modo manual (Espaço segurado ou preferência "Manual") só o
   * usuário encerra.
   */
  const iniciar = useCallback(
    async (modo: ModoGravacao, silencioFinalMs = 2000) => {
      if (sessao.current || abrindo.current) return;
      setEstado("aguardando");
      const pedido = { cancelado: false };
      abrindo.current = pedido;
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        abrindo.current = null;
        setEstado("parado");
        if (!pedido.cancelado)
          ev.current.aoErro("Microfone não autorizado ou indisponível.");
        return;
      }
      abrindo.current = null;
      // Cancelado (Esc / novo clique) enquanto o microfone abria: não começa a gravar.
      if (pedido.cancelado) {
        stream.getTracks().forEach((t) => t.stop());
        setEstado("parado");
        return;
      }
      const tipo = [
        "audio/webm;codecs=opus",
        "audio/ogg;codecs=opus",
        "audio/webm",
      ].find((t) => MediaRecorder.isTypeSupported(t));
      const gravador = new MediaRecorder(
        stream,
        tipo ? { mimeType: tipo } : undefined,
      );
      const partes: Blob[] = [];
      gravador.ondataavailable = (e) => e.data.size && partes.push(e.data);

      const ctx = new AudioContext();
      const analisador = ctx.createAnalyser();
      analisador.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analisador);
      const amostras = new Float32Array(analisador.fftSize);

      const inicio = performance.now();
      const calibracao: number[] = [];
      let limiar = 0.02;
      let acimaMs = 0;
      let falaMs = 0;
      let silencioMs = 0;
      let captando = false;
      let enviarAoParar = false;

      const encerrar = (enviar: boolean) => {
        if (!sessao.current) return;
        sessao.current = null;
        enviarAoParar = enviar;
        clearInterval(laco);
        if (gravador.state === "recording") gravador.stop();
        else gravador.onstop?.(new Event("stop"));
      };
      gravador.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        setEstado("parado");
        setNivel(0);
        const temFala = falaMs >= FALA_MINIMA_MS;
        if (enviarAoParar && temFala) {
          ev.current.aoFala(
            new Blob(partes, {
              type: (gravador.mimeType || "audio/webm").split(";")[0],
            }),
          );
        } else if (enviarAoParar || !temFala) {
          ev.current.aoSilencio();
        }
      };

      const laco = setInterval(() => {
        analisador.getFloatTimeDomainData(amostras);
        let soma = 0;
        for (const v of amostras) soma += v * v;
        const rms = Math.sqrt(soma / amostras.length);
        const decorrido = performance.now() - inicio;
        setNivel(Math.min(1, rms / (limiar * 4)));

        if (decorrido < CALIBRACAO_MS) {
          calibracao.push(rms);
          return;
        }
        if (calibracao.length) {
          const ordenado = [...calibracao].sort((a, b) => a - b);
          const piso = ordenado[Math.floor(ordenado.length / 2)];
          limiar = Math.min(0.08, Math.max(0.012, piso * 3.5));
          calibracao.length = 0;
        }

        if (rms > limiar) {
          acimaMs += QUADRO_MS;
          silencioMs = 0;
          if (acimaMs >= 150 && !captando) {
            captando = true;
            setEstado("captando");
          }
          if (captando) falaMs += QUADRO_MS;
        } else {
          acimaMs = 0;
          if (captando) silencioMs += QUADRO_MS;
        }

        if (modo === "automatico") {
          if (captando && silencioMs >= silencioFinalMs) {
            if (falaMs >= FALA_MINIMA_MS) {
              window.dispatchEvent(
                new CustomEvent("jardis:fim-da-fala", {
                  detail: { t: performance.now() },
                }),
              );
              encerrar(true);
            } else {
              // Ruído curto: volta a aguardar a fala de verdade.
              captando = false;
              falaMs = 0;
              silencioMs = 0;
              setEstado("aguardando");
            }
          } else if (!captando && decorrido >= ESPERA_MAXIMA_MS) {
            encerrar(false);
          }
        }
        if (decorrido >= DURACAO_MAXIMA_MS) encerrar(true);
      }, QUADRO_MS);

      sessao.current = { encerrar };
      gravador.start();
    },
    [],
  );

  /** Encerra e envia (se houve fala); sem fala, termina em silêncio, sem erro. */
  const encerrar = useCallback(() => {
    if (abrindo.current) {
      // Ainda abrindo o microfone: não houve fala.
      abrindo.current.cancelado = true;
      ev.current.aoSilencio();
    } else sessao.current?.encerrar(true);
  }, []);
  /** Descarta a gravação (também durante a abertura do microfone). */
  const cancelar = useCallback(() => {
    if (abrindo.current) abrindo.current.cancelado = true;
    else sessao.current?.encerrar(false);
  }, []);

  useEffect(
    () => () => {
      if (abrindo.current) abrindo.current.cancelado = true;
      sessao.current?.encerrar(false);
    },
    [],
  );

  return {
    estado,
    gravando: estado !== "parado",
    nivel,
    iniciar,
    encerrar,
    cancelar,
  };
}
