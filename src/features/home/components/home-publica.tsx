"use client";

import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  ChevronDown,
  History,
  LogIn,
  MessageSquareText,
  Mic,
  Square,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { ProvedorReactQuery } from "@/providers/react-query";

import {
  type EstadoHome,
  type PainelHome,
  rotulos,
  type SessaoHome,
} from "../contratos";
import { useInteracaoHome } from "../hooks/use-interacao-home";
import { FundoDigital } from "../visual/fundo-digital";
import { Representacao } from "../visual/representacao";
import { ContaHome, SairHome } from "./conta-home";
import { ControlesVoz } from "./controles-voz";
import { Logo } from "./logo";
import { PainelContextual } from "./painel-contextual";

type Motivo = "sessao_ausente" | "sem_permissao" | "indisponivel" | null;

function Cena({
  estado,
  nivel,
  nivelSaida,
  titulo,
  legenda,
  controles,
  rodape,
  lateral,
  ativo,
  emVoz,
}: {
  estado: EstadoHome;
  nivel: number;
  nivelSaida?: () => number;
  titulo: ReactNode;
  legenda: string;
  controles: ReactNode;
  rodape: ReactNode;
  lateral?: ReactNode;
  ativo?: boolean;
  emVoz?: boolean;
}) {
  return (
    <main id="conteudo" className={"palco" + (lateral ? " com-painel" : "")}>
      <section className="conversa-home" aria-label="Conversa com o Jardis">
        <div className="campo-visual">
          <Representacao
            estado={estado}
            nivel={nivel}
            nivelSaida={nivelSaida}
          />
        </div>
        <div className="dialogo-home">
          <div className="estado-home" role="status" data-estado={estado}>
            <i />
            {rotulos[estado]}
          </div>
          {ativo ? (
            <p className={emVoz ? "titulo-turno legenda-fala" : "titulo-turno"}>
              {titulo}
            </p>
          ) : (
            <h1>{titulo}</h1>
          )}
          {legenda && (
            <p className="legenda" role="status">
              {legenda}
            </p>
          )}
          {controles}
          <div className="rodape-conversa">{rodape}</div>
        </div>
      </section>
      {lateral}
    </main>
  );
}

function ConversaPrivada({
  sessao,
  contexto,
  painel,
  abrir,
}: {
  sessao: SessaoHome;
  contexto: string;
  painel: PainelHome | null;
  abrir: (painel: PainelHome | null) => void;
}) {
  const [texto, escrever] = useState("");
  const campo = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = campo.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(132, el.scrollHeight) + "px";
  }, [texto]);
  const interacao = useInteracaoHome(sessao, contexto, abrir);
  const {
    mensagens,
    resposta,
    pergunta,
    aviso,
    estado,
    gravando,
    ocupado,
    interrompivel,
  } = interacao;
  const ultima = mensagens.data?.at(-1);
  const mensagem = resposta || pergunta || ultima?.conteudo || "";
  const longa = mensagem.length > 145 || mensagem.includes("\n");
  const emVoz = interacao.voz.ativa && interacao.voz.som;
  const titulo = emVoz ? (
    interacao.legendaFalando || " "
  ) : longa ? (
    <button className="nav-item" onClick={() => abrir("transcricao")}>
      Ler mensagem completa
    </button>
  ) : (
    mensagem || "Como posso ajudar?"
  );
  const legenda =
    aviso ||
    (mensagens.isError
      ? "Não foi possível carregar a conversa. Consulte a transcrição."
      : "");
  function enviar() {
    if (!texto.trim() || ocupado) return;
    interacao.enviarTexto(texto);
    escrever("");
  }
  return (
    <Cena
      estado={estado}
      nivel={interacao.nivel}
      nivelSaida={interacao.nivelSaida}
      titulo={titulo}
      legenda={legenda}
      ativo={!!(pergunta || ultima || emVoz)}
      emVoz={interacao.voz.ativa}
      controles={
        <form
          className="compositor-home"
          onSubmit={(e) => {
            e.preventDefault();
            enviar();
          }}
        >
          <AudioLines className="som" aria-hidden="true" />
          <textarea
            ref={campo}
            aria-label="Mensagem para o Jardis"
            placeholder="Escreva uma mensagem…"
            rows={1}
            maxLength={4000}
            value={texto}
            onChange={(e) => escrever(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                enviar();
              }
            }}
          />
          {interrompivel && (
            <button
              className="icone"
              type="button"
              aria-label="Interromper resposta ou gravação"
              title="Interromper"
              onClick={interacao.interromper}
            >
              <Square />
            </button>
          )}
          <button
            className={"icone mic" + (gravando ? " ligado" : "")}
            type="button"
            aria-label={
              interacao.voz.ativa
                ? "Encerrar sessão de voz"
                : "Falar com o Jardis"
            }
            aria-pressed={interacao.voz.ativa}
            title={
              interacao.voz.ativa
                ? "Encerrar sessão de voz"
                : "Iniciar conversa por voz"
            }
            onClick={
              interacao.voz.ativa
                ? interacao.voz.encerrar
                : () => {
                    interacao.pararReplay();
                    void interacao.voz.iniciar();
                  }
            }
          >
            <Mic />
          </button>
          <button
            className="enviar"
            aria-label="Enviar mensagem"
            disabled={!texto.trim() || ocupado}
          >
            <ArrowUp />
          </button>
        </form>
      }
      rodape={
        <>
          <ControlesVoz voz={interacao.voz} />
          <button
            className="nav-item"
            aria-expanded={painel === "transcricao"}
            onClick={() =>
              abrir(painel === "transcricao" ? null : "transcricao")
            }
          >
            <MessageSquareText /> Ver conversa
          </button>
        </>
      }
      lateral={
        painel && (
          <PainelContextual
            tipo={painel}
            contexto={contexto}
            fechar={() => abrir(null)}
            selecionar={(id) => {
              interacao.interromper();
              interacao.selecionar(id);
              abrir("transcricao");
            }}
            id={interacao.id}
            ocupado={interrompivel}
            mensagens={mensagens.data ?? []}
            carregando={!!interacao.id && mensagens.isPending}
            erroMensagens={mensagens.isError}
            tentar={() => void mensagens.refetch()}
            pergunta={pergunta}
            resposta={resposta}
            ouvir={interacao.ouvir}
            pararReplay={interacao.pararReplay}
            vozAtiva={interacao.voz.ativa}
          />
        )
      }
    />
  );
}

export function HomePublica({
  sessao,
  motivo,
}: {
  sessao: SessaoHome | null;
  motivo: Motivo;
}) {
  const [login, identificar] = useState(false);
  const [painel, abrir] = useState<PainelHome | null>(null);
  const [contexto, mudar] = useState(sessao?.contextos[0]?.slug ?? "");
  useEffect(() => {
    if (!sessao) return;
    try {
      const anterior = sessionStorage.getItem(
        "jardis:home:contexto:" + sessao.id,
      );
      if (anterior && sessao.contextos.some((c) => c.slug === anterior))
        mudar(anterior);
    } catch {
      /* Usar o primeiro contexto permitido. */
    }
  }, [sessao]);
  const autorizado = !!sessao && !!contexto;
  useEffect(() => {
    const restaurar = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restaurar);
    return () => window.removeEventListener("pageshow", restaurar);
  }, []);
  return (
    <div id="inicio" className="home-jardis">
      <FundoDigital />
      <a className="pular" href="#conteudo">
        Pular para a conversa
      </a>
      <header className="topo-home">
        <Logo />
        <nav aria-label="Conversa">
          <button
            className={"aba " + (!painel ? "atual" : "")}
            onClick={() => abrir(null)}
          >
            <AudioLines />
            Conversa
          </button>
          <button
            className={"aba " + (painel === "historico" ? "atual" : "")}
            disabled={!autorizado && !!sessao}
            onClick={() =>
              autorizado
                ? abrir(painel === "historico" ? null : "historico")
                : identificar(true)
            }
          >
            <History />
            Histórico
          </button>
        </nav>
        <div className="conta">
          {sessao || motivo === "sem_permissao" ? (
            <details>
              <summary>
                <UserRound />
                <span>{sessao?.nome ?? "Conta"}</span>
                <ChevronDown />
              </summary>
              <div className="menu-conta">
                {sessao?.painel && (
                  <Link href="/admin" prefetch={false}>
                    Painel administrativo <ArrowUpRight />
                  </Link>
                )}
                <SairHome />
              </div>
            </details>
          ) : (
            <button className="entrar" onClick={() => identificar(true)}>
              <LogIn /> Entrar
            </button>
          )}
        </div>
      </header>
      {autorizado && sessao ? (
        <ProvedorReactQuery key={sessao.id}>
          <ConversaPrivada
            key={contexto}
            sessao={sessao}
            contexto={contexto}
            painel={painel}
            abrir={abrir}
          />
        </ProvedorReactQuery>
      ) : (
        <Cena
          estado={motivo === "indisponivel" ? "indisponivel" : "disponivel"}
          nivel={0}
          titulo="Olá, eu sou o Jardis."
          legenda={
            motivo === "indisponivel"
              ? "Serviço de identificação indisponível. Atualize a página para tentar novamente."
              : sessao || motivo === "sem_permissao"
                ? "Sua conta não possui acesso à conversa."
                : "Entre para conversar comigo por voz ou texto."
          }
          controles={
            !sessao &&
            motivo !== "sem_permissao" && (
              <div className="compositor-home visitante">
                <button className="escrever" onClick={() => identificar(true)}>
                  <AudioLines className="som" />
                  Escreva uma mensagem…
                </button>
                <button
                  className="icone mic"
                  aria-label="Entrar para usar o microfone"
                  onClick={() => identificar(true)}
                >
                  <Mic />
                </button>
                <button
                  className="enviar"
                  aria-label="Entrar para enviar mensagem"
                  onClick={() => identificar(true)}
                >
                  <ArrowRight />
                </button>
              </div>
            )
          }
          rodape={
            motivo === "indisponivel" && (
              <button
                className="nav-item"
                onClick={() => window.location.reload()}
              >
                Tentar novamente
              </button>
            )
          }
        />
      )}
      <footer className="base-home">
        <Link href="/demonstracao" prefetch={false}>
          Explorar demonstração ↗
        </Link>
        {autorizado ? (
          <label>
            Contexto{" "}
            <select
              value={contexto}
              onChange={(e) => {
                abrir(null);
                mudar(e.target.value);
                try {
                  sessionStorage.setItem(
                    "jardis:home:contexto:" + sessao.id,
                    e.target.value,
                  );
                } catch {
                  /* Opcional. */
                }
              }}
            >
              {sessao.contextos.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.nome}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span>Acesso privado</span>
        )}
      </footer>
      {login && <ContaHome fechar={() => identificar(false)} />}
    </div>
  );
}
