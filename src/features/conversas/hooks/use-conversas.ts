"use client";

import { useMutation, useQuery } from "@tanstack/react-query";

import { interromperResposta } from "../actions/conversa.actions";
import { chavesConversas } from "../constants/chaves-query";
import {
  buscarMensagens,
  consultarEstadoServicos,
  listarConversas,
} from "../queries/conversas.queries";
import type { MensagemConversa } from "../types/conversa";

export function useListaConversas(contexto: string) {
  return useQuery({
    queryKey: chavesConversas.lista(contexto),
    queryFn: () => listarConversas(contexto),
  });
}

export function useMensagens(contexto: string, conversaId: string | null) {
  return useQuery({
    queryKey: chavesConversas.mensagens(contexto, conversaId),
    queryFn: () => buscarMensagens(contexto, conversaId!),
    enabled: !!conversaId,
    // Etapa 12.1: com tarefa de agente em andamento, busca de novo a cada 5 s para mostrar o aviso
    // de conclusão gravado pelo executor (sem progresso simulado).
    refetchInterval: (q) =>
      temTarefaEmAndamento(q.state.data) ? 5_000 : false,
  });
}

export function useEstadoServicos() {
  return useQuery({
    queryKey: chavesConversas.servicos,
    queryFn: () => consultarEstadoServicos(),
    refetchInterval: 15_000,
  });
}

export function useInterromperResposta() {
  return useMutation({ mutationFn: () => interromperResposta() });
}

const FINAIS = new Set(["concluida", "falhou", "cancelada"]);

/** Há tarefa criada nesta conversa sem aviso final, ou um aviso final que anuncia tarefa seguinte? */
export function temTarefaEmAndamento(
  mensagens: MensagemConversa[] | undefined,
) {
  const estados = new Map<string, { final: boolean; continua: boolean }>();
  for (const m of mensagens ?? []) {
    if (!m.tarefa) continue;
    const atual = estados.get(m.tarefa.id);
    const final = FINAIS.has(m.tarefa.estado);
    estados.set(m.tarefa.id, {
      final: (atual?.final ?? false) || final,
      continua: final ? !!m.tarefa.continua : (atual?.continua ?? false),
    });
  }
  return [...estados.values()].some((e) => !e.final || e.continua);
}
