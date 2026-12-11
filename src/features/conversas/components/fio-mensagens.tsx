"use client";

import { ListChecks, Mic, Volume2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { MensagemConversa } from "../types/conversa";
import { BotaoCopiar } from "./botao-copiar";
import { TextoMarkdown } from "./texto-markdown";

// Mensagens da conversa. Só mostra o que veio do servidor (nada simulado).
export function FioMensagens({
  mensagens,
  pendente,
  respostaParcial,
  aoOuvir,
}: {
  mensagens: MensagemConversa[];
  pendente: string | null;
  /** Resposta chegando em tempo real (null = nenhuma em andamento). */
  respostaParcial: string | null;
  aoOuvir: (id: string) => void;
}) {
  const fim = useRef<HTMLDivElement>(null);
  // Corpo com chaves de propósito: nos navegadores atuais (Chrome/Edge 158+) scrollIntoView()
  // devolve uma Promise, e um efeito que devolve algo que não é função derruba o React
  // ("TypeError: ... is not a function" ao rodar a limpeza do efeito).
  useEffect(() => {
    fim.current?.scrollIntoView({ block: "end" });
  }, [mensagens.length, pendente, respostaParcial]);

  if (!mensagens.length && !pendente && respostaParcial === null) {
    return (
      <div className="text-muted-foreground flex flex-1 items-center justify-center p-6 text-center text-sm">
        Escreva uma mensagem ou use o microfone para conversar com o Jardis.
      </div>
    );
  }
  return (
    <div
      role="log"
      aria-label="Mensagens da conversa"
      className="flex flex-1 flex-col gap-3 overflow-y-auto p-4"
    >
      {mensagens.map((m) => (
        <article
          key={m.id}
          data-id={m.id}
          data-papel={m.papel}
          data-estado={m.estado}
          className={cn(
            "max-w-[85%] rounded-xl px-3 py-2 text-sm",
            m.papel === "usuario"
              ? "bg-primary text-primary-foreground self-end whitespace-pre-wrap"
              : "bg-card self-start border",
            m.estado === "erro" && "border-destructive/40 text-destructive",
            m.estado === "interrompida" && "text-muted-foreground italic",
          )}
        >
          {m.papel === "assistente" ? (
            <TextoMarkdown texto={m.conteudo} />
          ) : (
            m.conteudo
          )}
          {m.conhecimento && <ResumoConhecimento c={m.conhecimento} />}
          {m.tarefa && (
            <Link
              href={`/admin/tarefas/${m.tarefa.id}`}
              data-tarefa={m.tarefa.id}
              className="bg-muted mt-2 flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-xs underline-offset-2 hover:underline"
            >
              <ListChecks className="size-3.5" />
              {m.tarefa.estado === "concluida"
                ? "Tarefa concluída · ver resultados e fontes"
                : m.tarefa.estado === "falhou" ||
                    m.tarefa.estado === "cancelada"
                  ? "Tarefa encerrada sem conclusão · ver histórico"
                  : "Tarefa em segundo plano · acompanhar"}
            </Link>
          )}
          <footer className="mt-1 flex items-center gap-2 text-[11px] opacity-70">
            {m.origem === "voz" && (
              <Mic className="size-3" aria-label="por voz" />
            )}
            {m.duracaoMs !== undefined && (
              <span>
                {(m.duracaoMs / 1000).toLocaleString("pt-BR", {
                  maximumFractionDigits: 1,
                })}{" "}
                s
              </span>
            )}
            {m.modelo && (
              <span
                data-modelo={m.modelo}
                title={
                  m.provedor
                    ? `Respondido por: ${m.provedor} · ${m.modelo}`
                    : undefined
                }
              >
                · {m.modelo}
              </span>
            )}
            {m.papel === "assistente" &&
              !m.modelo &&
              m.estado === "concluida" && (
                <span title="Resposta montada só pelo código, sem modelo">
                  · Jardis (código)
                </span>
              )}
            {m.substituicao && (
              <span
                data-substituicao={m.substituicao.solicitado}
                title={`Motivo: ${m.substituicao.motivo}`}
              >
                · no lugar de{" "}
                {m.substituicao.solicitado || "o modelo configurado"} (
                {m.substituicao.motivo})
              </span>
            )}
            {m.papel === "assistente" && m.estado === "concluida" && (
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-1.5"
                onClick={() => aoOuvir(m.id)}
                aria-label="Ouvir resposta"
              >
                <Volume2 className="size-3.5" /> Ouvir
              </Button>
            )}
            {m.papel === "assistente" && m.estado === "concluida" && (
              <BotaoCopiar conteudo={m.conteudo} />
            )}
          </footer>
        </article>
      ))}
      {pendente && (
        <article className="bg-primary/70 text-primary-foreground max-w-[85%] self-end rounded-xl px-3 py-2 text-sm whitespace-pre-wrap">
          {pendente}
        </article>
      )}
      {respostaParcial !== null && (
        <article
          data-papel="parcial"
          aria-busy="true"
          className="bg-card max-w-[85%] self-start rounded-xl border px-3 py-2 text-sm"
        >
          {respostaParcial ? (
            <TextoMarkdown texto={respostaParcial} />
          ) : (
            <span className="text-muted-foreground">…</span>
          )}
        </article>
      )}
      <div ref={fim} />
    </div>
  );
}

/** Transparência: que conhecimento registrado foi usado ou gravado nesta resposta. */
function ResumoConhecimento({
  c,
}: {
  c: NonNullable<MensagemConversa["conhecimento"]>;
}) {
  const partes: string[] = [];
  if (c.registrados)
    partes.push(
      `${c.registrados} ${c.registrados === 1 ? "informação registrada" : "informações registradas"}`,
    );
  if (c.conflitos)
    partes.push(
      `${c.conflitos} ${c.conflitos === 1 ? "conflito" : "conflitos"} para esclarecer`,
    );
  if (c.usado.length)
    partes.push(
      `consultado: ${c.usado.map((u) => `${u.nome} (${u.contexto})`).join(", ")}`,
    );
  if (!partes.length && c.contextosEnvolvidos.length > 1)
    partes.push(`empresas: ${c.contextosEnvolvidos.join(", ")}`);
  if (!partes.length) return null;
  return (
    <p
      data-conhecimento
      className="text-muted-foreground mt-2 border-t pt-1 text-[11px]"
    >
      Conhecimento · {partes.join(" · ")}
    </p>
  );
}
