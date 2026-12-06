"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { chavesConversas } from "@/features/conversas/constants/chaves-query";
import { useGravador } from "@/features/conversas/hooks/use-gravador";
import { lerNdjson } from "@/features/conversas/lib/ler-ndjson";
import { transcreverAudio } from "@/features/voz/actions/transcrever-audio";
import type { EventoFluxo } from "@/features/voz/lib/fala-progressiva";

import {
  comandoDaHome,
  type EstadoHome,
  type PainelHome,
  type SessaoHome,
} from "../contratos";
import { consultarPainel } from "../queries/consultar-painel";
import { useSaidaVoz } from "./use-saida-voz";

export function useInteracaoHome(
  sessao: SessaoHome,
  contexto: string,
  abrir: (painel: PainelHome) => void,
) {
  const cache = useQueryClient();
  const chave = "jardis:home:" + sessao.id + ":" + contexto;
  const [id, setId] = useState<string | null>(null);
  const [estado, setEstado] = useState<EstadoHome>("disponivel");
  const [aviso, avisar] = useState("");
  const [pergunta, setPergunta] = useState("");
  const [resposta, setResposta] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const fluxo = useRef<AbortController | null>(null);
  const turno = useRef(0);
  const usando = useRef(false);
  const falhaDeSaida = useRef(false);
  const gravacaoValida = useRef(false);
  const mensagens = useQuery({
    queryKey: chavesConversas.mensagens(contexto, id),
    queryFn: async () =>
      (
        await consultarPainel({
          tipo: "transcricao",
          contexto,
          conversaId: id!,
        })
      ).mensagens,
    enabled: !!id,
  });

  function selecionar(novo: string | null) {
    setEstado("disponivel");
    setId(novo);
    setPergunta("");
    setResposta("");
    avisar("");
    try {
      if (novo) sessionStorage.setItem(chave, novo);
      else sessionStorage.removeItem(chave);
    } catch {
      /* O histórico continua acessível pelo painel. */
    }
  }
  useEffect(() => {
    try {
      setId(sessionStorage.getItem(chave));
    } catch {
      /* Armazenamento opcional. */
    }
    const sequencia = turno;
    const captura = gravacaoValida;
    return () => {
      captura.current = false;
      sequencia.current++;
      fluxo.current?.abort();
    };
  }, [chave]);

  const fala = useSaidaVoz({
    aoTerminar: () => setEstado("disponivel"),
    aoErro: () => {
      falhaDeSaida.current = true;
      setEstado("indisponivel");
      avisar("Não foi possível reproduzir a voz. A resposta está em texto.");
    },
  });

  async function enviar(texto: string, origem: "voz" | "texto") {
    const comando = comandoDaHome(texto);
    if (comando) {
      if (origem === "voz") fala.parar();
      if (origem === "voz") avisar("Você disse “" + texto + "”.");
      if (comando === "admin") {
        if (sessao.painel) window.location.assign("/admin");
        else avisar("Acesso ao painel indisponível para este perfil.");
      } else abrir(comando);
      setEstado("disponivel");
      return;
    }
    const controle = new AbortController();
    fluxo.current = controle;
    const geracao = ++turno.current;
    usando.current = true;
    setOcupado(true);
    setEstado("processando");
    setPergunta(texto);
    setResposta("");
    avisar("");
    const falar = origem === "voz";
    let conversa = id;
    let terminou = false;
    let recebeuAudio = false;
    let erro = "";
    try {
      const r = await fetch("/api/conversas/fluxo", {
        method: "POST",
        signal: controle.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contexto,
          conversaId: id,
          texto,
          origem,
          falar,
        }),
      });
      if (!r.ok || !r.body) {
        if (r.status === 401 || r.status === 403)
          throw new Error(
            "Sessão ou permissão indisponível. Atualize a página para entrar.",
          );
        const dados = await r.json().catch(() => null);
        throw new Error(
          dados?.erro || "Servidor indisponível. Tente novamente.",
        );
      }
      for await (const evento of lerNdjson<EventoFluxo>(r.body)) {
        if (geracao !== turno.current) return;
        switch (evento.tipo) {
          case "inicio":
            if (evento.conversaId) {
              conversa = evento.conversaId;
              setId(conversa);
              try {
                sessionStorage.setItem(chave, conversa);
              } catch {
                /* Opcional. */
              }
            }
            break;
          case "texto":
            setResposta((anterior) => anterior + evento.delta);
            setEstado("respondendo");
            break;
          case "etapa":
            avisar(evento.detalhe);
            break;
          case "audio":
            recebeuAudio = true;
            if (falar) fala.enfileirar(evento.wav);
            break;
          case "audio-indisponivel":
            avisar("Voz indisponível. A resposta está em texto.");
            break;
          case "erro":
            erro = evento.erro;
            break;
          case "fim":
            terminou = true;
            break;
        }
      }
      if (erro || !terminou)
        throw new Error(
          erro ||
            "A conexão foi interrompida. Consulte a transcrição antes de reenviar.",
        );
      if (geracao !== turno.current) return;
      usando.current = false;
      if (recebeuAudio && !falhaDeSaida.current) fala.finalizar();
      else {
        if (falar) fala.parar();
        setEstado("disponivel");
      }
      avisar(
        falar && (!recebeuAudio || falhaDeSaida.current)
          ? "Voz indisponível. A resposta está em texto."
          : "",
      );
    } catch (e) {
      if (!controle.signal.aborted && geracao === turno.current) {
        fala.parar();
        setEstado("erro");
        avisar(e instanceof Error ? e.message : "Falha de comunicação.");
      }
    } finally {
      if (fluxo.current === controle) fluxo.current = null;
      if (conversa) {
        await Promise.all([
          cache.invalidateQueries({
            queryKey: chavesConversas.mensagens(contexto, conversa),
          }),
          cache.invalidateQueries({
            queryKey: chavesConversas.lista(contexto),
          }),
        ]);
      }
      if (geracao === turno.current) {
        usando.current = false;
        setOcupado(false);
        if (terminou) {
          setPergunta("");
          setResposta("");
        }
      }
    }
  }

  async function transcrever(blob: Blob) {
    const geracao = ++turno.current;
    usando.current = true;
    setOcupado(true);
    setEstado("processando");
    avisar("Transcrevendo sua fala…");
    const form = new FormData();
    form.set("contexto", contexto);
    form.set("audio", blob);
    try {
      const r = await transcreverAudio(form);
      if (geracao !== turno.current) return;
      if (!r.ok) {
        fala.parar();
        setEstado(r.motivo === "sem_fala" ? "disponivel" : "erro");
        avisar(r.erro);
        return;
      }
      avisar("");
      await enviar(r.texto, "voz");
    } catch {
      if (geracao === turno.current) {
        setEstado("erro");
        avisar("Falha ao transcrever sua fala.");
      }
    } finally {
      if (geracao === turno.current) {
        usando.current = false;
        setOcupado(false);
      }
    }
  }
  const mic = useGravador({
    aoFala: (blob) => {
      if (gravacaoValida.current) void transcrever(blob);
    },
    aoSilencio: () => {
      if (!gravacaoValida.current) return;
      fala.parar();
      avisar("Nenhuma fala detectada.");
      setEstado((anterior) =>
        anterior === "interrompido" ? anterior : "disponivel",
      );
    },
    aoErro: (m) => {
      fala.parar();
      setEstado("erro");
      avisar(m);
    },
  });

  function interromper() {
    gravacaoValida.current = false;
    turno.current++;
    usando.current = false;
    fluxo.current?.abort();
    fluxo.current = null;
    mic.cancelar();
    fala.parar();
    setOcupado(false);
    setEstado("interrompido");
    avisar("");
    setPergunta("");
    setResposta("");
  }
  const parar = useRef<() => void>(() => {});
  parar.current = () => {
    if (usando.current || mic.gravando || fala.falando) interromper();
  };
  useEffect(() => {
    const ocultar = () => {
      if (document.hidden) parar.current();
    };
    document.addEventListener("visibilitychange", ocultar);
    return () => document.removeEventListener("visibilitychange", ocultar);
  }, []);
  function microfone() {
    if (mic.gravando) return mic.encerrar();
    if (
      typeof MediaRecorder === "undefined" ||
      typeof AudioContext === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setEstado("indisponivel");
      avisar("Este navegador não oferece gravação de voz. Use o texto.");
      return;
    }
    interromper();
    gravacaoValida.current = true;
    falhaDeSaida.current = false;
    avisar("");
    try {
      fala.desbloquear();
    } catch {
      falhaDeSaida.current = true;
      avisar("Reprodução de voz indisponível.");
    }
    setEstado("escutando");
    void mic
      .iniciar(
        sessao.silencioMs === null ? "manual" : "automatico",
        sessao.silencioMs ?? undefined,
      )
      .catch(() => {
        setEstado("erro");
        avisar("Não foi possível abrir o gravador.");
      });
  }
  return {
    id,
    selecionar,
    mensagens,
    pergunta,
    resposta,
    aviso,
    estado,
    nivel: mic.nivel,
    nivelSaida: fala.nivelSaida,
    ocupado,
    gravando: mic.gravando,
    interrompivel:
      ocupado || mic.gravando || fala.falando || estado === "respondendo",
    microfone,
    interromper,
    enviarTexto(texto: string) {
      if (usando.current || mic.gravando || !texto.trim()) return;
      fala.parar();
      void enviar(texto.trim(), "texto");
    },
  };
}
