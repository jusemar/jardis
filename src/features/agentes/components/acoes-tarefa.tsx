"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";

import {
  cancelarTarefa,
  incorporarFornecedorAoConhecimento,
} from "../actions/tarefas.actions";

export function BotaoCancelar({ id }: { id: string }) {
  const [pendente, iniciar] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={pendente}
        onClick={() =>
          iniciar(async () => {
            const r = await cancelarTarefa(id);
            setMsg(r.ok ? r.mensagem : r.erro);
          })
        }
      >
        Cancelar tarefa
      </Button>
      {msg && <span className="text-muted-foreground text-xs">{msg}</span>}
    </span>
  );
}

/** Guardar no conhecimento: ação explícita do usuário, nunca automática. */
export function BotaoIncorporar({
  id,
  indice,
}: {
  id: string;
  indice: number;
}) {
  const [pendente, iniciar] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={pendente || !!msg}
        onClick={() =>
          iniciar(async () => {
            const r = await incorporarFornecedorAoConhecimento(id, indice);
            setMsg(r.ok ? r.mensagem : r.erro);
          })
        }
      >
        Guardar no conhecimento (informação de terceiro)
      </Button>
      {msg && <span className="text-muted-foreground text-xs">{msg}</span>}
    </span>
  );
}
