"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  History,
  List,
  MessageSquareText,
  Plus,
  X,
} from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";

import { BotaoCopiar } from "@/features/conversas/components/botao-copiar";
import { TextoMarkdown } from "@/features/conversas/components/texto-markdown";
import { chavesConversas } from "@/features/conversas/constants/chaves-query";
import type { MensagemConversa } from "@/features/conversas/types/conversa";

import type { PainelHome } from "../contratos";
import { consultarPainel } from "../queries/consultar-painel";

export const paineis = {
  historico: { nome: "Histórico", icone: History },
  fornecedores: { nome: "Fornecedores", icone: List },
  transcricao: { nome: "Conversa", icone: MessageSquareText },
};

function Historico({
  contexto,
  selecionar,
  ocupado,
  id,
}: {
  contexto: string;
  selecionar: (id: string | null) => void;
  ocupado: boolean;
  id: string | null;
}) {
  const lista = useQuery({
    queryKey: chavesConversas.lista(contexto),
    queryFn: async () =>
      (await consultarPainel({ tipo: "historico", contexto })).conversas,
  });
  return (
    <>
      <button
        className="nav-item nova"
        disabled={ocupado}
        onClick={() => selecionar(null)}
      >
        <Plus /> Nova conversa
      </button>
      {lista.isError ? (
        <button onClick={() => void lista.refetch()}>
          Falha ao consultar. Tentar novamente
        </button>
      ) : lista.isPending ? (
        <p role="status">Consultando histórico…</p>
      ) : lista.data.length ? (
        <ul>
          {lista.data.map((c) => (
            <li key={c.id}>
              <button
                className="registro"
                aria-current={id === c.id || undefined}
                onClick={() => selecionar(c.id)}
                disabled={ocupado}
              >
                <span>
                  {c.titulo}
                  <small>
                    {new Date(c.atualizadoEm).toLocaleDateString("pt-BR")}
                  </small>
                </span>
                <ArrowUpRight />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nenhuma conversa neste contexto.</p>
      )}
    </>
  );
}

function Fornecedores({ contexto }: { contexto: string }) {
  const lista = useQuery({
    queryKey: ["home", "fornecedores", contexto],
    queryFn: async () =>
      (await consultarPainel({ tipo: "fornecedores", contexto })).fornecedores,
    retry: false,
  });
  if (lista.isError)
    return (
      <button onClick={() => void lista.refetch()}>
        Falha ao consultar. Tentar novamente
      </button>
    );
  if (lista.isPending) return <p role="status">Consultando fornecedores…</p>;
  if (!lista.data.itens.length)
    return <p>Nenhum fornecedor registrado neste contexto.</p>;
  return (
    <>
      <ul>
        {lista.data.itens.map((item) => (
          <li className="fornecedor" key={item.id}>
            {item.nome}
            <small>{item.contexto}</small>
          </li>
        ))}
      </ul>
      {lista.data.mais && <small>Exibindo os primeiros 50 fornecedores.</small>}
    </>
  );
}

const Conteudo = memo(function Conteudo({ texto }: { texto: string }) {
  return (
    <div className="conteudo-conversa">
      <TextoMarkdown texto={texto} />
    </div>
  );
});

export function PainelContextual({
  tipo,
  contexto,
  fechar,
  selecionar,
  id,
  ocupado,
  mensagens,
  carregando,
  erroMensagens,
  tentar,
  pergunta,
  resposta,
  ouvir,
  pararReplay,
  vozAtiva,
}: {
  tipo: PainelHome;
  contexto: string;
  fechar: () => void;
  selecionar: (id: string | null) => void;
  id: string | null;
  ocupado: boolean;
  mensagens: MensagemConversa[];
  carregando: boolean;
  erroMensagens: boolean;
  tentar: () => void;
  pergunta: string;
  resposta: string;
  ouvir: (id: string) => void;
  pararReplay: () => void;
  vozAtiva: boolean;
}) {
  const [largura, dimensionar] = useState(460);
  const [expandido, expandir] = useState(false);
  const [novas, indicar] = useState(false);
  const lista = useRef<HTMLDivElement>(null);
  const acompanha = useRef(true);
  const arrasto = useRef<{ x: number; largura: number }>(null);
  const ajustar = (valor: number) =>
    dimensionar(Math.min(760, Math.max(340, valor)));
  useEffect(() => {
    if (acompanha.current && lista.current)
      lista.current.scrollTop = lista.current.scrollHeight;
    else if (tipo === "transcricao") indicar(true);
  }, [mensagens, pergunta, resposta, tipo]);
  useEffect(() => {
    acompanha.current = true;
    indicar(false);
    if (lista.current) lista.current.scrollTop = lista.current.scrollHeight;
  }, [id, tipo]);
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const anterior = document.activeElement;
    botao.current?.focus({ preventScroll: true });
    return () => {
      if (anterior instanceof HTMLElement && anterior.isConnected)
        anterior.focus({ preventScroll: true });
    };
  }, [tipo]);
  const Icone = paineis[tipo].icone;
  const ultima = mensagens.at(-1);
  return (
    <aside
      className={"painel-home" + (expandido ? " expandido" : "")}
      style={{ width: expandido ? undefined : largura }}
      aria-labelledby="titulo-painel"
      onKeyDown={(e) => {
        if (e.key === "Escape") fechar();
      }}
    >
      <div
        className="divisao-conversa"
        role="separator"
        aria-label="Largura do painel"
        aria-orientation="vertical"
        aria-valuemin={340}
        aria-valuemax={760}
        aria-valuenow={largura}
        tabIndex={expandido ? -1 : 0}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          ajustar(largura + (e.key === "ArrowLeft" ? 24 : -24));
        }}
        onPointerDown={(e) => {
          if (expandido) return;
          arrasto.current = {
            x: e.clientX,
            largura: e.currentTarget.parentElement!.clientWidth,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const origem = arrasto.current;
          if (origem) ajustar(origem.largura + origem.x - e.clientX);
        }}
        onLostPointerCapture={() => {
          arrasto.current = null;
        }}
      />
      <div className="linha">
        <h2 id="titulo-painel">
          <Icone />
          {paineis[tipo].nome}
        </h2>
        <button
          type="button"
          className="expandir-conversa"
          onClick={() => expandir(!expandido)}
        >
          {expandido ? "Restaurar largura" : "Expandir"}
        </button>
        <button
          ref={botao}
          className="icone"
          onClick={fechar}
          aria-label="Fechar painel"
        >
          <X />
        </button>
      </div>
      <div
        className="lista-conversa"
        ref={lista}
        onScroll={(e) => {
          const el = e.currentTarget;
          acompanha.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          if (acompanha.current) indicar(false);
        }}
      >
        {tipo === "historico" && (
          <Historico {...{ contexto, selecionar, ocupado, id }} />
        )}
        {tipo === "fornecedores" && <Fornecedores contexto={contexto} />}
        {tipo === "transcricao" && (
          <>
            {erroMensagens ? (
              <button onClick={tentar}>
                Falha ao ler mensagens. Tentar novamente
              </button>
            ) : carregando ? (
              <p role="status">Carregando mensagens…</p>
            ) : (
              !mensagens.length &&
              !pergunta && <p>As mensagens da conversa aparecerão aqui.</p>
            )}
            {mensagens.map((m) => (
              <article key={m.id} className={m.papel}>
                <small>
                  {m.papel === "usuario" ? "Você" : "Jardis"}
                  {m.origem === "voz" && " · Voz"}
                  {m.estado === "interrompida" && " · Interrompida"}
                </small>
                <Conteudo texto={m.conteudo} />
                <BotaoCopiar conteudo={m.conteudo} />
                {m.papel === "assistente" && m.estado === "concluida" && (
                  <>
                    <button
                      disabled={vozAtiva || ocupado}
                      onClick={() => ouvir(m.id)}
                    >
                      Ouvir
                    </button>
                    <button onClick={pararReplay}>Parar áudio</button>
                  </>
                )}
              </article>
            ))}
            {pergunta &&
              !(
                ultima?.papel === "usuario" && ultima.conteudo === pergunta
              ) && (
                <article>
                  <small>Você</small>
                  <p>{pergunta}</p>
                </article>
              )}
            {resposta && (
              <article>
                <small>Jardis</small>
                <Conteudo texto={resposta} />
              </article>
            )}
          </>
        )}
      </div>
      {novas && (
        <button
          onClick={() => {
            if (lista.current)
              lista.current.scrollTop = lista.current.scrollHeight;
            acompanha.current = true;
            indicar(false);
          }}
        >
          Ir para as novas mensagens
        </button>
      )}
    </aside>
  );
}
