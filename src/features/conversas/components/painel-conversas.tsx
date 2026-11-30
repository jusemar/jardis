"use client";

// Seção Conversas: texto e voz com o Jardis, histórico por contexto e estado dos serviços.
// Fluxo de voz: gravar → transcrever (Whisper local) → enviar → resposta → falar (Kokoro local).
import { useCallback, useEffect, useRef, useState } from "react";

import { transcreverAudio } from "@/features/voz/actions/transcrever-audio";

import {
  useEnviarMensagem,
  useInterromperResposta,
  useMensagens,
} from "../hooks/use-conversas";
import { useVoz } from "../hooks/use-voz";
import type { EstadoInteracao } from "../types/interacao";
import { Compositor } from "./compositor";
import { EstadoServicos } from "./estado-servicos";
import { FioMensagens } from "./fio-mensagens";
import { IndicadorEstado } from "./indicador-estado";
import { ListaConversas } from "./lista-conversas";
import { type OpcaoContexto, SeletorContexto } from "./seletor-contexto";

const AVISO_APOS_MS = 1500;

export function PainelConversas({ contextos }: { contextos: OpcaoContexto[] }) {
  const [contexto, setContexto] = useState(contextos[0]?.slug ?? "");
  const [conversaId, setConversaId] = useState<string | null>(null);
  const [estado, setEstadoBruto] = useState<EstadoInteracao>("disponivel");
  const [detalhe, setDetalhe] = useState<string | undefined>();
  const [pendente, setPendente] = useState<string | null>(null);
  const [ouvirRespostas, setOuvirRespostas] = useState(false);

  const mensagens = useMensagens(contexto, conversaId);
  const envio = useEnviarMensagem(contexto);
  const interrupcao = useInterromperResposta();

  const definirEstado = useCallback((novo: EstadoInteracao, info?: string) => {
    setEstadoBruto(novo);
    setDetalhe(info);
  }, []);

  // "Interrompido" é passageiro: volta a "Disponível" depois de 2,5 s.
  useEffect(() => {
    if (estado !== "interrompido") return;
    const t = setTimeout(() => definirEstado("disponivel"), 2500);
    return () => clearTimeout(t);
  }, [estado, definirEstado]);

  const voz = useVoz({
    aoTerminarGravacao: (audio) => void processarAudio(audio),
    aoTerminarFala: (interrompida) =>
      definirEstado(interrompida ? "interrompido" : "disponivel"),
    aoErro: (m) => definirEstado("erro", m),
  });
  const urlAudio = (id: string) =>
    `/api/voz/mensagens/${id}?contexto=${encodeURIComponent(contexto)}`;

  async function enviar(texto: string, origem: "texto" | "voz") {
    setPendente(texto);
    definirEstado("processando", "Pensando…");
    // Aviso falado rápido (ideia do Matheus) só em turnos de voz que demoram.
    const aviso =
      origem === "voz"
        ? setTimeout(
            () => void voz.tocar("/api/voz/aviso", { silencioso: true }),
            AVISO_APOS_MS,
          )
        : undefined;
    try {
      const r = await envio.mutateAsync({
        contexto,
        conversaId,
        texto,
        origem,
      });
      // A resposta chegou: o aviso não pode mais tocar (senão cortaria a resposta).
      clearTimeout(aviso);
      setPendente(null);
      if (r.conversaId) setConversaId(r.conversaId);
      if (!r.ok) return definirEstado("erro", r.erro);
      if (r.resposta.estado === "interrompida")
        return definirEstado("interrompido");
      if (r.resposta.estado === "erro")
        return definirEstado("erro", r.resposta.conteudo);
      if (origem === "voz" || ouvirRespostas) {
        definirEstado("respondendo", "Gerando voz…");
        await voz.tocar(urlAudio(r.resposta.id));
      } else definirEstado("disponivel");
    } catch {
      definirEstado("erro", "Falha de comunicação com o servidor do Jardis.");
    } finally {
      clearTimeout(aviso);
      setPendente(null);
    }
  }

  async function processarAudio(audio: Blob) {
    definirEstado("processando", "Transcrevendo…");
    const dados = new FormData();
    dados.append("contexto", contexto);
    dados.append("audio", audio);
    try {
      const r = await transcreverAudio(dados);
      if (!r.ok) return definirEstado("erro", r.erro);
      await enviar(r.texto, "voz");
    } catch {
      definirEstado("erro", "Falha ao enviar o áudio.");
    }
  }

  function alternarMicrofone() {
    if (voz.gravando) return voz.pararGravacao();
    definirEstado("escutando");
    void voz.iniciarGravacao();
  }

  function interromper() {
    if (voz.falando) return void voz.pararFala(true);
    if (envio.isPending) {
      interrupcao.mutate();
      definirEstado("processando", "Interrompendo…");
    }
  }

  // Atalhos (do Jarvis do Matheus): segurar Espaço fala; Esc interrompe.
  const atalhos = useRef({
    alternarMicrofone,
    interromper,
    gravando: voz.gravando,
  });
  atalhos.current = { alternarMicrofone, interromper, gravando: voz.gravando };
  useEffect(() => {
    const emCampo = (e: KeyboardEvent) =>
      (e.target as HTMLElement)?.closest(
        "input, textarea, [role=combobox], button",
      );
    const baixo = (e: KeyboardEvent) => {
      if (e.key === "Escape") atalhos.current.interromper();
      if (
        e.code === "Space" &&
        !e.repeat &&
        !emCampo(e) &&
        !atalhos.current.gravando
      ) {
        e.preventDefault();
        atalhos.current.alternarMicrofone();
      }
    };
    const cima = (e: KeyboardEvent) => {
      if (e.code === "Space" && !emCampo(e) && atalhos.current.gravando)
        atalhos.current.alternarMicrofone();
    };
    window.addEventListener("keydown", baixo);
    window.addEventListener("keyup", cima);
    return () => {
      window.removeEventListener("keydown", baixo);
      window.removeEventListener("keyup", cima);
    };
  }, []);

  const ocupado = envio.isPending || estado === "processando";
  const lista = (
    <ListaConversas
      contexto={contexto}
      ativa={conversaId}
      aoSelecionar={(id) => {
        voz.pararFala(false);
        setConversaId(id);
        definirEstado("disponivel");
      }}
      aoNova={() => {
        setConversaId(null);
        definirEstado("disponivel");
      }}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 pl-16 md:pl-4">
        <h1 className="text-lg font-semibold">Conversas</h1>
        <SeletorContexto
          contextos={contextos}
          valor={contexto}
          desabilitado={ocupado || voz.gravando}
          aoMudar={(slug) => {
            setContexto(slug);
            setConversaId(null);
            definirEstado("disponivel");
          }}
        />
        <EstadoServicos />
        <label className="text-muted-foreground ml-auto flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={ouvirRespostas}
            onChange={(e) => setOuvirRespostas(e.target.checked)}
          />
          Ouvir respostas de texto
        </label>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 border-r p-3 lg:flex lg:flex-col">
          {lista}
        </aside>
        <section
          className="flex min-w-0 flex-1 flex-col"
          aria-label="Conversa atual"
        >
          <details className="border-b px-3 py-2 lg:hidden">
            <summary className="text-muted-foreground cursor-pointer text-sm">
              Histórico de conversas
            </summary>
            <div className="mt-2 max-h-60 overflow-y-auto">{lista}</div>
          </details>
          <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
            <IndicadorEstado
              estado={voz.gravando ? "escutando" : estado}
              detalhe={detalhe}
              nivel={voz.nivel}
            />
          </div>
          <FioMensagens
            mensagens={conversaId ? (mensagens.data ?? []) : []}
            pendente={pendente}
            aoOuvir={(id) => {
              definirEstado("respondendo", "Gerando voz…");
              void voz.tocar(urlAudio(id));
            }}
          />
          <Compositor
            ocupado={ocupado}
            gravando={voz.gravando}
            podeInterromper={voz.falando || envio.isPending}
            aoEnviar={(t) => void enviar(t, "texto")}
            aoMicrofone={alternarMicrofone}
            aoInterromper={interromper}
          />
        </section>
      </div>
    </div>
  );
}
