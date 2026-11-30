import { z } from "zod";

/**
 * Variáveis de ambiente lidas pela aplicação, validadas com Zod.
 * Nenhuma credencial é lida nesta etapa.
 */
const esquemaAmbiente = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  // "1" habilita a pré-visualização local do painel (somente em `next dev`).
  JARDIS_ADMIN_PREVIEW_LOCAL: z.enum(["0", "1"]).default("0"),
});

export function lerAmbiente() {
  const resultado = esquemaAmbiente.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    JARDIS_ADMIN_PREVIEW_LOCAL: process.env.JARDIS_ADMIN_PREVIEW_LOCAL,
  });
  // Valor inválido = comportamento mais restritivo (pré-visualização desligada).
  if (!resultado.success) {
    return { NODE_ENV: "production", JARDIS_ADMIN_PREVIEW_LOCAL: "0" } as const;
  }
  return resultado.data;
}
