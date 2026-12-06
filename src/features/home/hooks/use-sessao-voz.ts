"use client";

import { useEffect, useRef, useState } from "react";

import { captarFrase, erroDeEntrada } from "./captura-voz";
import { SaidaDeVoz } from "./use-saida-voz";

type Sessao = {
  saida: SaidaDeVoz;
  captura?: AbortController;
  geracao: number;
  pronta: boolean;
  muda: boolean;
  ocupada: boolean;
};
export function useSessaoVoz(
  silencio: number | null,
  eventos: {
    aoFrase: (audio: Blob) => Promise<void>;
    aoCancelar: () => void;
    estado: (
      fase:
        "escutando" | "disponivel" | "erro" | "processando" | "interrompido",
      aviso: string,
    ) => void;
  },
) {
  const atual = useRef<Sessao | null>(null);
  const ev = useRef(eventos);
  ev.current = eventos;
  const [ativa, ativar] = useState(false),
    [gravando, gravar] = useState(false),
    [muda, silenciar] = useState(false);
  const [som, sonorizar] = useState(true),
    somAtual = useRef(true);
  const [nivel, medir] = useState(0);

  function encerrar() {
    const s = atual.current;
    atual.current = null;
    if (s) {
      s.captura?.abort();
      s.saida.ctx.onstatechange = null;
      s.saida.fechar();
      ev.current.aoCancelar();
    }
    ativar(false);
    silenciar(false);
    gravar(false);
    medir(0);
  }
  const fechar = useRef(encerrar);
  fechar.current = encerrar;
  useEffect(() => {
    const ocultar = () => {
      if (document.hidden && atual.current) {
        fechar.current();
        ev.current.estado(
          "disponivel",
          "Sessão de voz encerrada ao sair da aba.",
        );
      }
    };
    document.addEventListener("visibilitychange", ocultar);
    return () => {
      document.removeEventListener("visibilitychange", ocultar);
      fechar.current();
    };
  }, []);
  function falhar(s: Sessao, e: unknown) {
    if (atual.current !== s) return;
    encerrar();
    ev.current.estado("erro", erroDeEntrada(e));
  }
  async function ouvir(s: Sessao) {
    if (atual.current !== s || !s.pronta || s.muda || s.ocupada || s.captura)
      return;
    const geracao = ++s.geracao;
    const ac = new AbortController();
    s.captura = ac;
    ev.current.estado("processando", "Abrindo o microfone…");
    try {
      const blob = await captarFrase(s.saida.ctx, ac.signal, silencio ?? 2000, {
        aoAbrir: () => {
          gravar(true);
          ev.current.estado("escutando", "Microfone ativo · Pode falar");
        },
        nivel: medir,
        semSinal: () =>
          ev.current.estado(
            "escutando",
            "Ainda não detectei fala. Confira o microfone selecionado no navegador.",
          ),
      });
      if (geracao !== s.geracao || atual.current !== s) return;
      s.captura = undefined;
      gravar(false);
      medir(0);
      s.ocupada = true;
      await ev.current.aoFrase(blob);
      if (geracao !== s.geracao || atual.current !== s) return;
      // Resíduo acústico do alto-falante após o último buffer chegar à saída física.
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (geracao !== s.geracao || atual.current !== s) return;
      s.ocupada = false;
      if (s.muda) ev.current.estado("disponivel", "Microfone silenciado.");
      else void ouvir(s);
    } catch (e) {
      if (!ac.signal.aborted && geracao === s.geracao) falhar(s, e);
    }
  }
  async function iniciar() {
    if (atual.current) return;
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof AudioContext === "undefined"
    ) {
      ev.current.estado(
        "erro",
        "Abra a Home em localhost ou HTTPS e permita o microfone neste navegador.",
      );
      return;
    }
    let saida: SaidaDeVoz;
    try {
      saida = new SaidaDeVoz();
    } catch {
      ev.current.estado(
        "erro",
        "Não foi possível abrir o dispositivo de áudio do navegador.",
      );
      return;
    }
    const s: Sessao = {
      saida,
      geracao: 0,
      muda: false,
      ocupada: false,
      pronta: false,
    };
    atual.current = s;
    ativar(true);
    ev.current.estado("processando", "Preparando o áudio…");
    try {
      // Liberar o contexto no gesto original, antes de aguardar a permissão de captura.
      if (!saida.ctx.audioWorklet)
        throw new Error(
          "Captura de áudio indisponível. Abra a Home diretamente em uma versão atual do Edge.",
        );
      await Promise.all([
        saida.ctx.resume(),
        saida.ctx.audioWorklet.addModule("/jardis-captura.js"),
      ]);
      if (atual.current !== s) return;
      s.pronta = true;
      saida.ctx.onstatechange = () => {
        if (atual.current === s && saida.ctx.state !== "running")
          falhar(
            s,
            new Error(
              "O dispositivo de áudio foi pausado. Confira a saída e inicie a voz novamente.",
            ),
          );
      };
      await ouvir(s);
    } catch (e) {
      falhar(s, e);
    }
  }
  function alternarMic() {
    const s = atual.current;
    if (!s) return;
    s.muda = !s.muda;
    silenciar(s.muda);
    if (s.muda && !s.ocupada) {
      s.geracao++;
      s.captura?.abort();
      s.captura = undefined;
      gravar(false);
      medir(0);
      ev.current.estado("disponivel", "Microfone silenciado.");
    }
    if (!s.muda) void ouvir(s);
  }
  function interromper() {
    const s = atual.current;
    if (!s) return;
    s.geracao++;
    s.captura?.abort();
    s.captura = undefined;
    s.saida.interromper();
    s.ocupada = false;
    ev.current.aoCancelar();
    gravar(false);
    medir(0);
    if (!s.muda) void ouvir(s);
    else ev.current.estado("interrompido", "Microfone silenciado.");
  }
  function alternarSom() {
    somAtual.current = !somAtual.current;
    sonorizar(somAtual.current);
    if (!somAtual.current) atual.current?.saida.interromper();
  }
  return {
    ativa,
    gravando,
    muda,
    som,
    nivel,
    iniciar,
    encerrar,
    interromper,
    alternarMic,
    alternarSom,
    somHabilitado: () => somAtual.current,
    nivelSaida: () => atual.current?.saida.nivel() ?? 0,
    enfileirar: (wav: string, aoTocar?: () => void) => {
      if (somAtual.current) atual.current?.saida.adicionar(wav, aoTocar);
    },
    concluir: async () => {
      await atual.current?.saida.concluir();
    },
  };
}
