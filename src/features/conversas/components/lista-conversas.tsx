"use client";

import { MessageSquare, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { useListaConversas } from "../hooks/use-conversas";

// Histórico de conversas do usuário NO CONTEXTO selecionado.
export function ListaConversas({
  contexto,
  ativa,
  aoSelecionar,
  aoNova,
}: {
  contexto: string;
  ativa: string | null;
  aoSelecionar: (id: string) => void;
  aoNova: () => void;
}) {
  const { data, isLoading, isError } = useListaConversas(contexto);
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={aoNova}
        className="justify-start"
      >
        <Plus /> Nova conversa
      </Button>
      <nav
        aria-label="Conversas anteriores"
        className="flex min-h-0 flex-col gap-0.5 overflow-y-auto"
      >
        {isLoading && (
          <p className="text-muted-foreground px-2 text-xs">Carregando…</p>
        )}
        {isError && (
          <p className="text-destructive px-2 text-xs">
            Não foi possível carregar o histórico.
          </p>
        )}
        {data?.length === 0 && (
          <p className="text-muted-foreground px-2 text-xs">
            Nenhuma conversa neste contexto.
          </p>
        )}
        {data?.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => aoSelecionar(c.id)}
            aria-current={c.id === ativa ? "true" : undefined}
            className={cn(
              "text-muted-foreground hover:bg-accent hover:text-foreground flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm",
              c.id === ativa &&
                "bg-primary/10 text-primary hover:bg-primary/10 hover:text-primary",
            )}
          >
            <MessageSquare className="size-3.5 shrink-0" />
            <span className="truncate">{c.titulo}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
