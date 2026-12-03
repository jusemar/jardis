import "server-only";

import { eq } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import { preferenciasUsuario } from "@/db/schema";

import {
  MODO_PADRAO,
  type ModoFimDaFala,
  MODOS_FIM_DA_FALA,
} from "../constants/fim-da-fala";
import type { PreferenciaFimDaFala } from "../lib/fim-da-fala";

/** Preferência do usuário (padrão "pausado" se ainda não escolheu). O RLS só deixa ler a própria. */
export async function obterPreferenciaFimDaFala(
  usuarioId: string,
): Promise<PreferenciaFimDaFala> {
  const [linha] = await comEscopo({ usuarioId, contextoId: null }, (tx) =>
    tx
      .select()
      .from(preferenciasUsuario)
      .where(eq(preferenciasUsuario.usuarioId, usuarioId)),
  );
  const modo = MODOS_FIM_DA_FALA.includes(linha?.modoFimDaFala as ModoFimDaFala)
    ? (linha!.modoFimDaFala as ModoFimDaFala)
    : MODO_PADRAO;
  return {
    modo,
    silencioPersonalizadoMs: linha?.silencioPersonalizadoMs ?? null,
  };
}
