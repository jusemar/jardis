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
import { useEffect, useRef } from "react";

import { chavesConversas } from "@/features/conversas/constants/chaves-query";
import type { MensagemConversa } from "@/features/conversas/types/conversa";

import type { PainelHome } from "../contratos";
import { consultarPainel } from "../queries/consultar-painel";

export const paineis = {
  historico: { nome: "Histórico", icone: History },
  fornecedores: { nome: "Fornecedores", icone: List },
  transcricao: { nome: "Transcrição", icone: MessageSquareText },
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
}) {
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
      className="painel-home"
      aria-labelledby="titulo-painel"
      onKeyDown={(e) => {
        if (e.key === "Escape") fechar();
      }}
    >
      <div className="linha">
        <h2 id="titulo-painel">
          <Icone />
          {paineis[tipo].nome}
        </h2>
        <button
          ref={botao}
          className="icone"
          onClick={fechar}
          aria-label="Fechar painel"
        >
          <X />
        </button>
      </div>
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
            <article key={m.id}>
              <small>
                {m.papel === "usuario" ? "Você" : "Jardis"}
                {m.origem === "voz" && " · Voz"}
                {m.estado === "interrompida" && " · Interrompida"}
              </small>
              <p>{m.conteudo}</p>
            </article>
          ))}
          {pergunta &&
            !(ultima?.papel === "usuario" && ultima.conteudo === pergunta) && (
              <article>
                <small>Você</small>
                <p>{pergunta}</p>
              </article>
            )}
          {resposta && (
            <article>
              <small>Jardis</small>
              <p>{resposta}</p>
            </article>
          )}
        </>
      )}
    </aside>
  );
}
