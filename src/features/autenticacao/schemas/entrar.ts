import { z } from "zod";

// Validação do formulário de entrada (cliente e servidor do Better Auth).
export const esquemaEntrar = z.object({
  email: z.email("Informe um e-mail válido.").max(200),
  senha: z.string().min(1, "Informe a senha.").max(128),
});
export type DadosEntrar = z.infer<typeof esquemaEntrar>;
