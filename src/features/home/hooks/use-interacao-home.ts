"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { chavesConversas } from "@/features/conversas/constants/chaves-query";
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
import { useSessaoVoz } from "./use-sessao-voz";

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
    return () => {
      sequencia.current++;
      fluxo.current?.abort();
    };
  }, [chave]);

  const voz = useSessaoVoz(sessao.silencioMs, {
    aoFrase: transcrever,
    aoCancelar: cancelarTurno,
    estado: (fase, aviso) => {
      setEstado(fase);
      avisar(aviso);
    },
  });
  async function enviar(texto: string, origem: "voz" | "texto") {
    const comando = comandoDaHome(texto);
    if (comando) {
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
    const falar = origem === "voz" && voz.somHabilitado();
    let conversa = id;
    let terminou = false;
    let recebeuAudio = false;
    let erro = "";
    let erroSintese = false;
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
            if (falar) voz.enfileirar(evento.wav);
            break;
          case "audio-indisponivel":
            erroSintese = true;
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
      if (falar && voz.somHabilitado()) {
        if (erroSintese || !recebeuAudio)
          throw new Error(
            "A síntese de voz está indisponível. A resposta está na transcrição. Tente iniciar a voz novamente.",
          );
        await voz.concluir();
      }
      if (geracao === turno.current) {
        setEstado("disponivel");
        avisar("");
      }
    } catch (e) {
      if (!controle.signal.aborted && geracao === turno.current) {
        if (origem === "voz") throw e;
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
        if (r.motivo === "sem_fala") {
          avisar(r.erro);
          return;
        }
        throw new Error(r.erro);
      }
      await enviar(r.texto, "voz");
    } catch (e) {
      throw new Error(
        e instanceof Error ? e.message : "Falha ao enviar o áudio ao Jardis.",
      );
    } finally {
      if (geracao === turno.current) {
        usando.current = false;
        setOcupado(false);
      }
    }
  }
  function cancelarTurno() {
    turno.current++;
    usando.current = false;
    fluxo.current?.abort();
    fluxo.current = null;
    setOcupado(false);
    setEstado("interrompido");
    avisar("");
    setPergunta("");
    setResposta("");
  }
  return {
    id,
    selecionar,
    mensagens,
    pergunta,
    resposta,
    aviso,
    estado,
    ocupado,
    voz,
    nivel: voz.nivel,
    nivelSaida: voz.nivelSaida,
    gravando: voz.gravando,
    interrompivel: ocupado || estado === "respondendo",
    interromper: () => {
      if (voz.ativa) voz.interromper();
      else cancelarTurno();
    },
    enviarTexto(texto: string) {
      if (usando.current || !texto.trim()) return;
      if (voz.ativa) voz.encerrar();
      void enviar(texto.trim(), "texto");
    },
  };
}
