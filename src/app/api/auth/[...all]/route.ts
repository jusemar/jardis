import { toNextJsHandler } from "better-auth/next-js";

import { obterAuth } from "@/features/autenticacao/lib/auth";

// Rotas do Better Auth (/api/auth/*): entrar, sair, sessão.
export const { GET, POST } = toNextJsHandler((request: Request) =>
  obterAuth().handler(request),
);
