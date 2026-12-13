"use client";

// Seção Conversas: texto e voz com o Jardis, histórico por contexto e estado dos serviços.
// Resposta PROGRESSIVA: o texto aparece enquanto é gerado e a fala começa no 1º segmento
// sintetizado (os seguintes são preparados durante a reprodução).
// Voz: microfone com detecção automática de fala → Whisper local → fluxo → Kokoro local.
import { useQueryClient } from "@tanstack/react-query";
import { PanelLeftClose, PanelLeftOpen, SquarePen } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { SeletorFimDaFala } from "@/features/preferencias/components/seletor-fim-da-fala";
import {
  formatarSegundos,
  type PreferenciaFimDaFala,
  silencioDaPreferencia,
} from "@/features/preferencias/lib/fim-da-fala";
import { transcreverAudio } from "@/features/voz/actions/transcrever-audio";
import type { EventoFluxo } from "@/features/voz/lib/fala-progressiva";
import { cn } from "@/lib/utils";

import { aquecerMotor } from "../actions/conversa.actions";
import { chavesConversas } from "../constants/chaves-query";
import { useInterromperResposta, useMensagens } from "../hooks/use-conversas";
import { useGravador } from "../hooks/use-gravador";
import { useReprodutorFala } from "../hooks/use-reprodutor-fala";
import { fraseIncompleta } from "../lib/deteccao-fala";
import { lerNdjson } from "../lib/ler-ndjson";
import type { EstadoInteracao } from "../types/interacao";
import { Compositor } from "./compositor";
import { EstadoServicos } from "./estado-servicos";
import { FioMensagens } from "./fio-mensagens";
import { IndicadorEstado } from "./indicador-estado";
import { ListaConversas } from "./lista-conversas";
import { type OpcaoContexto, SeletorContexto } from "./seletor-contexto";

const AQUECER_A_CADA_MS = 4 * 60_000; // o Ollama descarrega o modelo após 10 min ocioso

export function PainelConversas({
  contextos,
  preferenciaFimDaFala,
}: {
  contextos: OpcaoContexto[];
  preferenciaFimDaFala: PreferenciaFimDaFala;
}) {
  const cliente = useQueryClient();
  const [contexto, setContexto] = useState(contextos[0]?.slug ?? "");
  const [conversaId, setConversaId] = useState<string | null>(null);
  const [estado, setEstadoBruto] = useState<EstadoInteracao>("disponivel");
  const [detalhe, setDetalhe] = useState<string | undefined>();
  const [pendente, setPendente] = useState<string | null>(null);
  const [respostaParcial, setRespostaParcial] = useState<string | null>(null);
  const [processando, setProcessando] = useState(false);
  const [ouvirRespostas, setOuvirRespostas] = useState(false);
  const [fimDaFala, setFimDaFala] = useState(preferenciaFimDaFala);
  const silencioFinalMs = silencioDaPreferencia(fimDaFala); // null = modo manual
  const fluxoAtivo = useRef<AbortController | null>(null);
  const ouvirAtivo = useRef<AbortController | null>(null);

  const mensagens = useMensagens(contexto, conversaId);
  const interrupcao = useInterromperResposta();
  const turnoAtual = useRef(0);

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

  // Mantém o modelo carregado enquanto a seção está aberta (evita o carregamento a frio).
  useEffect(() => {
    void aquecerMotor();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void aquecerMotor();
    }, AQUECER_A_CADA_MS);
    return () => clearInterval(t);
  }, []);

  const reprodutor = useReprodutorFala({
    aoComecar: () => definirEstado("respondendo"),
    aoTerminar: (interrompida) =>
      definirEstado(interrompida ? "interrompido" : "disponivel"),
  });

  /** Para tudo o que estiver em andamento (geração, síntese pendente e áudio). */
  function interromperTudo() {
    const tinhaFluxo = !!fluxoAtivo.current;
    fluxoAtivo.current?.abort();
    fluxoAtivo.current = null;
    ouvirAtivo.current?.abort();
    ouvirAtivo.current = null;
    if (tinhaFluxo) interrupcao.mutate();
    const tinhaFala = reprodutor.parar();
    return tinhaFluxo || tinhaFala;
  }

  async function atualizarHistorico(id: string | null) {
    await Promise.all([
      cliente.invalidateQueries({ queryKey: chavesConversas.lista(contexto) }),
      id
        ? cliente.invalidateQueries({
            queryKey: chavesConversas.mensagens(contexto, id),
          })
        : null,
    ]);
  }

  /** Envia a mensagem e recebe a resposta em fluxo (texto em tempo real + fala, se pedida). */
  async function responder(texto: string, origem: "texto" | "voz") {
    interromperTudo();
    const meuTurno = ++turnoAtual.current;
    const falar = origem === "voz" || ouvirRespostas;
    const controle = new AbortController();
    fluxoAtivo.current = controle;
    const fala = falar ? reprodutor.iniciar() : 0;
    let idConversa = conversaId;
    let recebeuAudio = false;
    let erro: string | null = null;
    setPendente(texto);
    setRespostaParcial("");
    setProcessando(true);
    definirEstado("processando", "Pensando…");
    try {
      const r = await fetch("/api/conversas/fluxo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contexto, conversaId, texto, origem, falar }),
        signal: controle.signal,
      });
      if (!r.ok || !r.body) {
        const d = (await r.json().catch(() => ({}))) as { erro?: string };
        throw new Error(
          d.erro ?? "Falha de comunicação com o servidor do Jardis.",
        );
      }
      for await (const e of lerNdjson<EventoFluxo>(r.body)) {
        if (e.tipo === "inicio" && e.conversaId) {
          // A pergunta já está gravada: troca a bolha provisória pela mensagem do histórico.
          idConversa = e.conversaId;
          setConversaId(e.conversaId);
          void cliente
            .invalidateQueries({
              queryKey: chavesConversas.mensagens(contexto, e.conversaId),
            })
            .then(() => setPendente(null));
        } else if (e.tipo === "etapa") setDetalhe(e.detalhe);
        else if (e.tipo === "texto")
          setRespostaParcial((p) => (p ?? "") + e.delta);
        else if (e.tipo === "audio") {
          recebeuAudio = true;
          reprodutor.enfileirar(fala, e.wav);
        } else if (e.tipo === "audio-indisponivel")
          setDetalhe("Voz indisponível: resposta só em texto.");
        else if (e.tipo === "erro") erro = e.erro;
      }
      // O turno terminou no servidor: daqui em diante não há o que interromper ("Nova conversa"
      // logo depois não pode mandar uma interrupção que cancelaria o PRÓXIMO turno).
      if (fluxoAtivo.current === controle) fluxoAtivo.current = null;
      await atualizarHistorico(idConversa);
      if (erro) {
        reprodutor.parar();
        definirEstado("erro", erro);
      } else if (falar && recebeuAudio) reprodutor.finalizar(fala);
      else {
        if (falar) reprodutor.parar();
        definirEstado("disponivel");
      }
    } catch (e) {
      if (controle.signal.aborted) await atualizarHistorico(idConversa);
      else
        definirEstado(
          "erro",
          (e as Error).message ||
            "Falha de comunicação com o servidor do Jardis.",
        );
    } finally {
      if (fluxoAtivo.current === controle) fluxoAtivo.current = null;
      // Só limpa a tela se nenhum turno mais novo começou enquanto este terminava.
      if (turnoAtual.current === meuTurno) {
        setPendente(null);
        setRespostaParcial(null);
        setProcessando(false);
      }
    }
  }

  /** Botão "Ouvir": fala uma resposta já gravada, também por segmentos. */
  async function ouvir(id: string) {
    interromperTudo();
    reprodutor.desbloquear();
    const controle = new AbortController();
    ouvirAtivo.current = controle;
    const fala = reprodutor.iniciar();
    let recebeuAudio = false;
    definirEstado("processando", "Preparando a voz…");
    try {
      const r = await fetch(
        `/api/voz/mensagens/${id}?contexto=${encodeURIComponent(contexto)}`,
        {
          signal: controle.signal,
        },
      );
      if (!r.ok || !r.body)
        throw new Error("Não foi possível gerar a voz desta resposta.");
      for await (const e of lerNdjson<EventoFluxo>(r.body)) {
        if (e.tipo === "audio") {
          recebeuAudio = true;
          reprodutor.enfileirar(fala, e.wav);
        }
      }
      if (recebeuAudio) reprodutor.finalizar(fala);
      else {
        reprodutor.parar();
        definirEstado("erro", "Serviço de voz indisponível.");
      }
    } catch (e) {
      if (!controle.signal.aborted) definirEstado("erro", (e as Error).message);
    } finally {
      if (ouvirAtivo.current === controle) ouvirAtivo.current = null;
    }
  }

  /** Transcreve e devolve o que fazer com o resultado (nada é enviado aqui). */
  async function transcrever(
    audio: Blob,
  ): Promise<{ texto: string; concluir: () => void }> {
    const dados = new FormData();
    dados.append("contexto", contexto);
    dados.append("audio", audio);
    try {
      const r = await transcreverAudio(dados);
      if (r.ok)
        return {
          texto: r.texto,
          concluir: () => void responder(r.texto, "voz"),
        };
      return {
        texto: "",
        concluir: () =>
          // Silêncio ou ruído não é erro: só volta a ficar disponível.
          r.motivo === "sem_fala"
            ? definirEstado("disponivel", "Nenhuma fala detectada.")
            : definirEstado("erro", r.erro),
      };
    } catch {
      return {
        texto: "",
        concluir: () => definirEstado("erro", "Falha ao enviar o áudio."),
      };
    }
  }

  const gravador = useGravador({
    aoFala: async (audio) => {
      definirEstado("processando", "Transcrevendo…");
      (await transcrever(audio)).concluir();
    },
    // Pausa no modo automático: frase que parou no meio ("…distribuidores de") continua sendo ouvida.
    aoPausa: async (audio, { esperaEsgotada }) => {
      const { texto, concluir } = await transcrever(audio);
      return !esperaEsgotada && fraseIncompleta(texto) ? null : concluir;
    },
    aoSilencio: () => definirEstado("disponivel", "Nenhuma fala detectada."),
    aoErro: (m) => definirEstado("erro", m),
  });

  const [modoGravacao, setModoGravacao] = useState<"automatico" | "manual">(
    "automatico",
  );

  function comecarAOuvir(modo: "automatico" | "manual") {
    reprodutor.desbloquear(); // gesto do usuário: libera o áudio da resposta no Chrome/Edge
    interromperTudo(); // falar por cima interrompe o Jardis
    setModoGravacao(modo);
    definirEstado("escutando");
    void gravador.iniciar(modo, silencioFinalMs ?? undefined);
  }

  function alternarMicrofone() {
    if (gravador.gravando) return gravador.encerrar();
    // Preferência "Manual": só o usuário encerra (novo clique no microfone).
    comecarAOuvir(silencioFinalMs === null ? "manual" : "automatico");
  }

  function interromper() {
    if (gravador.gravando) {
      gravador.cancelar();
      return definirEstado("disponivel");
    }
    if (interromperTudo()) definirEstado("interrompido");
  }

  // Atalhos (do Jarvis do Matheus): segurar Espaço fala; Esc interrompe/cancela.
  const atalhos = useRef({ comecarAOuvir, interromper, gravador });
  atalhos.current = { comecarAOuvir, interromper, gravador };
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
        !atalhos.current.gravador.gravando
      ) {
        e.preventDefault();
        atalhos.current.comecarAOuvir("manual");
      }
    };
    const cima = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !emCampo(e) &&
        atalhos.current.gravador.gravando
      )
        atalhos.current.gravador.encerrar();
    };
    window.addEventListener("keydown", baixo);
    window.addEventListener("keyup", cima);
    return () => {
      window.removeEventListener("keydown", baixo);
      window.removeEventListener("keyup", cima);
    };
  }, []);

  const ocupado = processando || estado === "processando";
  // Histórico de conversas RECOLHIDO por padrão (decisão do proprietário, 2026-12-10). Abrir/recolher só
  // muda a visibilidade: não apaga conversas, não interrompe resposta, voz ou tarefas e não muda o contexto.
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const novaConversa = () => {
    interromperTudo();
    setConversaId(null);
    definirEstado("disponivel");
  };
  const lista = (
    <ListaConversas
      contexto={contexto}
      ativa={conversaId}
      aoSelecionar={(id) => {
        interromperTudo();
        setConversaId(id);
        definirEstado("disponivel");
      }}
      aoNova={novaConversa}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 pl-16 md:pl-4">
        <h1 className="text-lg font-semibold">Conversas</h1>
        <SeletorContexto
          contextos={contextos}
          valor={contexto}
          desabilitado={ocupado || gravador.gravando}
          aoMudar={(slug) => {
            interromperTudo();
            setContexto(slug);
            setConversaId(null);
            definirEstado("disponivel");
          }}
        />
        <EstadoServicos />
        <div className="ml-auto">
          <SeletorFimDaFala
            valor={fimDaFala}
            aoMudar={setFimDaFala}
            desabilitado={gravador.gravando}
          />
        </div>
        <label className="text-muted-foreground flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={ouvirRespostas}
            onChange={(e) => setOuvirRespostas(e.target.checked)}
          />
          Ouvir respostas de texto
        </label>
      </header>
      <div className="flex min-h-0 flex-1">
        {/* Desktop: coluna que desliza (permanece montada: a lista e a conversa ativa são preservadas). */}
        <aside
          id="historico-conversas"
          aria-label="Histórico de conversas"
          inert={!historicoAberto}
          className={cn(
            "hidden shrink-0 overflow-hidden transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none lg:flex lg:flex-col",
            historicoAberto ? "w-60 border-r opacity-100" : "w-0 opacity-0",
          )}
        >
          <div className="flex min-h-0 w-60 flex-1 flex-col p-3">{lista}</div>
        </aside>
        <section
          className="flex min-w-0 flex-1 flex-col"
          aria-label="Conversa atual"
        >
          {/* Telas menores: o mesmo histórico, abaixo da barra, quando aberto. */}
          {historicoAberto && (
            <div
              id="historico-conversas-movel"
              className="max-h-60 overflow-y-auto border-b px-3 py-2 lg:hidden"
            >
              {lista}
            </div>
          )}
          <div className="flex items-center gap-2 border-b px-4 py-2">
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-expanded={historicoAberto}
                aria-controls="historico-conversas historico-conversas-movel"
                aria-label={
                  historicoAberto
                    ? "Recolher histórico de conversas"
                    : "Mostrar histórico de conversas"
                }
                title={
                  historicoAberto
                    ? "Recolher histórico de conversas"
                    : "Mostrar histórico de conversas"
                }
                onClick={() => setHistoricoAberto((v) => !v)}
              >
                {historicoAberto ? <PanelLeftClose /> : <PanelLeftOpen />}
              </Button>
              {!historicoAberto && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Nova conversa"
                  title="Nova conversa"
                  onClick={novaConversa}
                >
                  <SquarePen />
                </Button>
              )}
            </div>
            <IndicadorEstado
              estado={gravador.gravando ? "escutando" : estado}
              detalhe={
                gravador.gravando
                  ? gravador.estado === "abrindo"
                    ? "Abrindo o microfone…"
                    : modoGravacao === "manual"
                      ? "Ouvindo… clique no microfone (ou solte o Espaço) quando terminar"
                      : gravador.estado === "captando"
                        ? `Ouvindo sua fala… (encerro após ${formatarSegundos(silencioFinalMs ?? 2000)} de silêncio)`
                        : "Pode falar"
                  : detalhe
              }
              nivel={gravador.nivel}
            />
          </div>
          <FioMensagens
            mensagens={conversaId ? (mensagens.data ?? []) : []}
            pendente={pendente}
            respostaParcial={respostaParcial}
            aoOuvir={(id) => void ouvir(id)}
          />
          <Compositor
            ocupado={ocupado}
            gravando={gravador.gravando}
            podeInterromper={
              reprodutor.falando || processando || estado === "processando"
            }
            aoEnviar={(t) => {
              reprodutor.desbloquear();
              void responder(t, "texto");
            }}
            aoMicrofone={alternarMicrofone}
            aoInterromper={interromper}
          />
        </section>
      </div>
    </div>
  );
}
