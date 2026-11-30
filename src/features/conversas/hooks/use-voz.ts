"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const DURACAO_MAXIMA_MS = 60_000;

/**
 * Microfone e reprodução de áudio no navegador.
 * - Gravação (MediaRecorder, Opus) com medidor de nível (AnalyserNode).
 * - Reprodução interrompível; começar a gravar interrompe a fala (barge-in, ideia do Matheus).
 */
export function useVoz(eventos: {
  aoTerminarGravacao: (audio: Blob) => void;
  aoTerminarFala: (interrompida: boolean) => void;
  aoErro: (m: string) => void;
}) {
  const [gravando, setGravando] = useState(false);
  const [falando, setFalando] = useState(false);
  const [nivel, setNivel] = useState(0);
  const gravador = useRef<MediaRecorder | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  /** Áudio "silencioso" (aviso rápido) não muda estado nem dispara eventos. */
  const audioSilencioso = useRef(false);
  /** Resolve a promessa de `tocar` quando o áudio termina, falha OU é parado. */
  const resolverAtual = useRef<(() => void) | null>(null);
  const limpezas = useRef<Array<() => void>>([]);
  const ev = useRef(eventos);
  ev.current = eventos;

  const pararFala = useCallback((interrompida = true) => {
    const a = audio.current;
    if (!a) return false;
    a.onended = a.onerror = null;
    a.pause();
    audio.current = null;
    resolverAtual.current?.();
    resolverAtual.current = null;
    setFalando(false);
    if (!audioSilencioso.current) ev.current.aoTerminarFala(interrompida);
    return true;
  }, []);

  const tocar = useCallback(
    (url: string, opcoes: { silencioso?: boolean } = {}) =>
      new Promise<void>((resolve) => {
        if (audio.current) {
          // Trocar um áudio por outro (aviso → resposta) não é "interrupção": para sem eventos.
          audioSilencioso.current = true;
          pararFala(true);
        }
        const a = new Audio(url);
        audio.current = a;
        audioSilencioso.current = !!opcoes.silencioso;
        resolverAtual.current = resolve;
        a.onended = () => {
          audio.current = null;
          setFalando(false);
          if (!opcoes.silencioso) ev.current.aoTerminarFala(false);
          resolve();
        };
        a.onerror = () => {
          audio.current = null;
          setFalando(false);
          if (!opcoes.silencioso)
            ev.current.aoErro(
              "Não foi possível reproduzir o áudio (serviço de voz indisponível?).",
            );
          resolve();
        };
        if (!opcoes.silencioso) setFalando(true);
        a.play().catch(() => a.onerror?.(new Event("error")));
      }),
    [pararFala],
  );

  const iniciarGravacao = useCallback(async () => {
    if (gravador.current) return;
    pararFala(true); // barge-in: falar por cima interrompe o Jardis
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      ev.current.aoErro("Microfone não autorizado ou indisponível.");
      return;
    }
    const tipo = [
      "audio/webm;codecs=opus",
      "audio/ogg;codecs=opus",
      "audio/webm",
    ].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(
      stream,
      tipo ? { mimeType: tipo } : undefined,
    );
    const partes: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && partes.push(e.data);
    rec.onstop = () => {
      limpezas.current.forEach((f) => f());
      limpezas.current = [];
      gravador.current = null;
      setGravando(false);
      setNivel(0);
      const blob = new Blob(partes, {
        type: (rec.mimeType || "audio/webm").split(";")[0],
      });
      if (blob.size > 0) ev.current.aoTerminarGravacao(blob);
    };
    // Medidor de nível do microfone.
    const contextoAudio = new AudioContext();
    const analisador = contextoAudio.createAnalyser();
    analisador.fftSize = 512;
    contextoAudio.createMediaStreamSource(stream).connect(analisador);
    const amostras = new Uint8Array(analisador.fftSize);
    let quadro = 0;
    const medir = () => {
      analisador.getByteTimeDomainData(amostras);
      let pico = 0;
      for (const v of amostras) pico = Math.max(pico, Math.abs(v - 128));
      setNivel(Math.min(1, pico / 64));
      quadro = requestAnimationFrame(medir);
    };
    medir();
    const limite = setTimeout(
      () => rec.state === "recording" && rec.stop(),
      DURACAO_MAXIMA_MS,
    );
    limpezas.current = [
      () => cancelAnimationFrame(quadro),
      () => clearTimeout(limite),
      () => stream.getTracks().forEach((t) => t.stop()),
      () => void contextoAudio.close(),
    ];
    gravador.current = rec;
    rec.start();
    setGravando(true);
  }, [pararFala]);

  const pararGravacao = useCallback(() => {
    if (gravador.current?.state === "recording") gravador.current.stop();
  }, []);

  useEffect(
    () => () => {
      limpezas.current.forEach((f) => f());
      audio.current?.pause();
    },
    [],
  );

  return {
    gravando,
    falando,
    nivel,
    iniciarGravacao,
    pararGravacao,
    tocar,
    pararFala,
  };
}
