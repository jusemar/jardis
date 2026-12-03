"use client";

import { useMutation, useQuery } from "@tanstack/react-query";

import { interromperResposta } from "../actions/conversa.actions";
import { chavesConversas } from "../constants/chaves-query";
import {
  buscarMensagens,
  consultarEstadoServicos,
  listarConversas,
} from "../queries/conversas.queries";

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
