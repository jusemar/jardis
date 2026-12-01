// Fábrica do Better Auth (mesma biblioteca e adaptador Drizzle da Nooo).
// Recebe o banco por parâmetro para que scripts e testes usem bancos próprios.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

import { type BancoJardis, comEscopo } from "@/db/connection";
import {
  account,
  registrosAuditoria,
  session,
  user,
  verification,
} from "@/db/schema";

import { SENHA_MAXIMA, SENHA_MINIMA } from "../constants/senha";

export const PREFIXO_COOKIE = "jardis";

function obrigatoria(nome: string) {
  const valor = process.env[nome]?.trim();
  if (!valor)
    throw new Error(
      `${nome} não configurada (rode scripts/jardis-configurar-ambiente.sh).`,
    );
  return valor;
}

export function criarAuth(db: BancoJardis) {
  const baseURL = obrigatoria("BETTER_AUTH_URL");
  return betterAuth({
    baseURL,
    secret: obrigatoria("BETTER_AUTH_SECRET"),
    // Só a própria aplicação local pode chamar as rotas de autenticação.
    trustedOrigins: [baseURL, baseURL.replace("localhost", "127.0.0.1")],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification },
    }),
    emailAndPassword: {
      enabled: true,
      // Ninguém se cadastra sozinho: contas são criadas pelo procedimento do proprietário.
      disableSignUp: true,
      minPasswordLength: SENHA_MINIMA,
      maxPasswordLength: SENHA_MAXIMA,
    },
    session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 60 },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: { "/sign-in/email": { window: 60, max: 5 } },
    },
    advanced: { cookiePrefix: PREFIXO_COOKIE },
    // Auditoria de entradas no painel (sem IP completo, sem token, sem senha).
    databaseHooks: {
      session: {
        create: {
          after: async (nova) => {
            await comEscopo(
              { usuarioId: nova.userId, contextoId: null },
              (tx) =>
                tx.insert(registrosAuditoria).values({
                  usuarioId: nova.userId,
                  acao: "autenticacao.entrada",
                  resultado: "permitido",
                  detalhes: { navegador: (nova.userAgent ?? "").slice(0, 80) },
                }),
              db,
            ).catch((e) =>
              console.error("[auditoria] entrada", (e as Error).message),
            );
          },
        },
      },
    },
    telemetry: { enabled: false },
  });
}

export type AuthJardis = ReturnType<typeof criarAuth>;
