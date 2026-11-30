"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  enviarMensagem,
  interromperResposta,
} from "../actions/enviar-mensagem";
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

export function useEnviarMensagem(contexto: string) {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: enviarMensagem,
    onSettled: (resultado) => {
      cliente.invalidateQueries({ queryKey: chavesConversas.lista(contexto) });
      const id = resultado?.conversaId;
      if (id)
        cliente.invalidateQueries({
          queryKey: chavesConversas.mensagens(contexto, id),
        });
    },
  });
}

export function useInterromperResposta() {
  return useMutation({ mutationFn: () => interromperResposta() });
}
