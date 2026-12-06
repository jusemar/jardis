import "server-only";

import {
  comEscopo,
  type EscopoBanco,
  type TransacaoJardis,
} from "@/db/connection";
import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import type { Acesso } from "@/features/autenticacao/queries/obter-acesso";

// Escopos RLS para ler as tarefas do usuário no painel: a Geral (autorização transversal explícita)
// ou um contexto por vez. Nunca vê tarefas de outra pessoa nem de contexto sem vínculo (RLS).

export type AcessoPermitido = Extract<Acesso, { permitido: true }>;

export function escoposDoUsuario(
  a: AcessoPermitido,
): (EscopoBanco & { contextoId: string | null })[] {
  if (a.acessoTransversal)
    return [{ usuarioId: a.usuario.id, contextoId: null, modo: "geral" }];
  return a.contextos.map((c) => ({
    usuarioId: a.usuario.id,
    contextoId: c.id,
    modo: "contexto" as const,
  }));
}

/** Executa `fn` em cada escopo e junta os resultados. */
export async function emCadaEscopo<T>(
  a: AcessoPermitido,
  fn: (tx: TransacaoJardis) => Promise<T[]>,
) {
  const r: T[] = [];
  for (const e of escoposDoUsuario(a)) r.push(...(await comEscopo(e, fn)));
  return r;
}

/** Primeiro resultado não nulo entre os escopos (e o escopo em que foi encontrado). */
export async function primeiroEmEscopo<T>(
  a: AcessoPermitido,
  fn: (tx: TransacaoJardis) => Promise<T | null>,
): Promise<{ valor: T; escopo: EscopoBanco } | null> {
  for (const e of escoposDoUsuario(a)) {
    const valor = await comEscopo(e, fn);
    if (valor) return { valor, escopo: e };
  }
  return null;
}

/** Permissões do usuário NO contexto da tarefa (vínculo), para cancelar, aprovar ou incorporar. */
export function permissoesNoContexto(a: AcessoPermitido, contextoId: string) {
  const c = a.contextos.find((x) => x.id === contextoId);
  return permissoesEfetivas(a.papel, c?.papel ?? null);
}
