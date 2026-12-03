"use server";

// Ações auxiliares da seção Conversas. O envio de mensagens usa a rota progressiva
// /api/conversas/fluxo (texto em tempo real + fala), com as regras de lib/turno.ts.

import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";
import { interromperExecucao } from "@/features/motores/lib/limites";
import { obterMotorPadrao } from "@/features/motores/lib/registro-motores";

/** Interrompe a resposta em andamento do usuário atual. */
export async function interromperResposta(): Promise<boolean> {
  const acesso = await obterAcesso();
  if (!acesso.permitido) return false;
  return interromperExecucao(acesso.usuario.id);
}

/** Mantém o modelo carregado enquanto a seção Conversas está aberta (evita o carregamento a frio). */
export async function aquecerMotor(): Promise<boolean> {
  const acesso = await obterAcesso();
  if (!acesso.permitido) return false;
  await obterMotorPadrao()
    .aquecer()
    .catch(() => undefined);
  return true;
}
