import { z } from "zod";

import {
  LIMITES_PERSONALIZADO,
  MODOS_FIM_DA_FALA,
} from "../constants/fim-da-fala";

export const esquemaFimDaFala = z
  .object({
    modo: z.enum(MODOS_FIM_DA_FALA),
    silencioPersonalizadoMs: z
      .number()
      .int()
      .min(LIMITES_PERSONALIZADO.minimoMs)
      .max(LIMITES_PERSONALIZADO.maximoMs)
      .nullable(),
  })
  .transform((v) => ({
    ...v,
    silencioPersonalizadoMs:
      v.modo === "personalizado"
        ? (v.silencioPersonalizadoMs ?? LIMITES_PERSONALIZADO.padraoMs)
        : null,
  }));
