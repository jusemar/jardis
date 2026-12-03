"use server";

import { comEscopo } from "@/db/connection";
import { preferenciasUsuario } from "@/db/schema";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";

import type { PreferenciaFimDaFala } from "../lib/fim-da-fala";
import { esquemaFimDaFala } from "../schemas/fim-da-fala";

/** Salva a preferência de fim da fala do usuário logado (validada no servidor; RLS: só a própria). */
export async function salvarPreferenciaFimDaFala(
  entrada: unknown,
): Promise<
  { ok: true; preferencia: PreferenciaFimDaFala } | { ok: false; erro: string }
> {
  const acesso = await obterAcesso();
  if (!acesso.permitido) return { ok: false, erro: "Sessão expirada." };
  const dados = esquemaFimDaFala.safeParse(entrada);
  if (!dados.success) return { ok: false, erro: "Configuração inválida." };
  const usuarioId = acesso.usuario.id;
  await comEscopo({ usuarioId, contextoId: null }, (tx) =>
    tx
      .insert(preferenciasUsuario)
      .values({
        usuarioId,
        modoFimDaFala: dados.data.modo,
        silencioPersonalizadoMs: dados.data.silencioPersonalizadoMs,
      })
      .onConflictDoUpdate({
        target: preferenciasUsuario.usuarioId,
        set: {
          modoFimDaFala: dados.data.modo,
          silencioPersonalizadoMs: dados.data.silencioPersonalizadoMs,
          atualizadoEm: new Date(),
        },
      }),
  );
  return { ok: true, preferencia: dados.data };
}
