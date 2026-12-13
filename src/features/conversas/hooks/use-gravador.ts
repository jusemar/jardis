"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  DetectorDeFala,
  esperaMaximaDaFrase,
  QUADRO_MS,
} from "../lib/deteccao-fala";

// Captura no navegador, sem bibliotecas externas. A detecção (início, pausa e retomada) fica em
// lib/deteccao-fala.ts. A gravação começa no clique (o início da frase nunca é cortado) e o silêncio final é
// mantido (o fim também não).
//
// Na pausa, a gravação CONTINUA enquanto o painel confere o que já foi dito (`aoPausa`): se a pessoa retoma a
// fala ou a frase ficou no meio, nada é enviado e a escuta segue na mesma gravação. Só há um envio por fala.
const ESPERA_MAXIMA_MS = 8000; // modo automático: sem fala nesse tempo → encerra em silêncio, sem erro
const DURACAO_MAXIMA_MS = 60_000;

export type ModoGravacao = "automatico" | "manual";
export type EstadoGravador = "parado" | "abrindo" | "aguardando" | "captando";

/** O que fazer com a pausa: `null` = a frase não terminou, continua ouvindo; função = envia (uma vez). */
export type DecisaoDaPausa = (() => void) | null;
/** Com silêncio mais curto que isso ("Rápido"), a pessoa pediu corte imediato: não há conferência. */
const CONFERE_A_PARTIR_DE_MS = 1500;

export function useGravador(eventos: {
  aoFala: (audio: Blob) => void;
  aoPausa: (
    audio: Blob,
    info: { esperaEsgotada: boolean },
  ) => Promise<DecisaoDaPausa>;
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
      setEstado("abrindo");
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
      // 4096 amostras (~85 ms a 48 kHz) cobrem o quadro inteiro de 50 ms, sem trechos não medidos.
      analisador.fftSize = 4096;
      ctx.createMediaStreamSource(stream).connect(analisador);
      const amostras = new Float32Array(analisador.fftSize);

      const inicio = performance.now();
      const detector = new DetectorDeFala(silencioFinalMs);
      let ultimoQuadro = inicio;
      /** Conferência da pausa em andamento; muda de número quando a fala é retomada. */
      let conferencia = 0;
      let conferindo = false;
      let ultimaChamada = false;
      let aoConcluir: (() => void) | null = null;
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
        // Com o botão segurado quem decide é o usuário: voz baixa também é enviada.
        const temFala =
          detector.temFala ||
          (modo === "manual" && performance.now() - inicio > 600);
        if (aoConcluir) {
          aoConcluir(); // já transcrita na conferência da pausa: não envia o áudio de novo
        } else if (enviarAoParar && temFala) {
          ev.current.aoFala(
            new Blob(partes, {
              type: tipoDoAudio(),
            }),
          );
        } else if (enviarAoParar || !temFala) {
          ev.current.aoSilencio();
        }
      };

      const tipoDoAudio = () =>
        (gravador.mimeType || "audio/webm").split(";")[0];
      /** Áudio desde o clique até agora, sem parar de gravar. */
      const audioAteAqui = () =>
        new Promise<Blob>((resolver) => {
          gravador.addEventListener(
            "dataavailable",
            () => resolver(new Blob(partes, { type: tipoDoAudio() })),
            { once: true },
          );
          gravador.requestData();
        });
      const minhaSessao = { encerrar };
      const fimDaFala = () =>
        window.dispatchEvent(
          new CustomEvent("jardis:fim-da-fala", {
            detail: { t: performance.now() },
          }),
        );

      async function conferirPausa(esperaEsgotada: boolean) {
        const minha = ++conferencia;
        conferindo = true;
        const decisao = await audioAteAqui()
          .then((audio) => ev.current.aoPausa(audio, { esperaEsgotada }))
          .catch(() => () => ev.current.aoErro("Falha ao enviar o áudio."));
        // Retomou a fala, encerrou à mão ou cancelou enquanto conferia: esta conferência não vale mais.
        if (minha !== conferencia || sessao.current !== minhaSessao) return;
        conferindo = false;
        if (!decisao) return;
        aoConcluir = decisao;
        encerrar(true);
      }

      // Só agora pode falar: antes disso nada é gravado.
      setEstado("aguardando");
      const laco = setInterval(() => {
        analisador.getFloatTimeDomainData(amostras);
        let soma = 0;
        for (const v of amostras) soma += v * v;
        const rms = Math.sqrt(soma / amostras.length);
        const agora = performance.now();
        const decorrido = agora - inicio;
        const evento = detector.quadro(rms, agora - ultimoQuadro);
        ultimoQuadro = agora;
        setNivel(Math.min(1, rms / (detector.limiar * 4)));
        if (evento === "fala") {
          conferencia++;
          conferindo = false;
          ultimaChamada = false;
          setEstado("captando");
        } else if (evento === "ruido") setEstado("aguardando");

        if (modo === "automatico") {
          if (evento === "pausa") {
            fimDaFala();
            if (silencioFinalMs < CONFERE_A_PARTIR_DE_MS) encerrar(true);
            else void conferirPausa(false);
          } else if (
            // Frase incompleta e ninguém retomou: envia o que houver, uma vez.
            detector.temFala &&
            !conferindo &&
            !ultimaChamada &&
            detector.silencioMs >= esperaMaximaDaFrase(silencioFinalMs)
          ) {
            ultimaChamada = true;
            void conferirPausa(true);
          } else if (!detector.captando && decorrido >= ESPERA_MAXIMA_MS) {
            encerrar(false);
          }
        }
        if (decorrido >= DURACAO_MAXIMA_MS) encerrar(true);
      }, QUADRO_MS);

      sessao.current = minhaSessao;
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
