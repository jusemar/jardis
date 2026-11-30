import { z } from "zod";

// Validação no servidor de tudo o que chega do navegador.
export const esquemaEnviarMensagem = z.object({
  contexto: z.string().min(1).max(60),
  conversaId: z.uuid().nullable(),
  texto: z
    .string()
    .trim()
    .min(1, "Mensagem vazia.")
    .max(4000, "Mensagem longa demais (máx. 4.000 caracteres)."),
  origem: z.enum(["texto", "voz"]),
});
export type DadosEnviarMensagem = z.infer<typeof esquemaEnviarMensagem>;

export const esquemaConsulta = z.object({
  contexto: z.string().min(1).max(60),
  conversaId: z.uuid().optional(),
});
