import "server-only";

import { obterBanco } from "@/db/connection";

import { type AuthJardis, criarAuth } from "./criar-auth";

// Instância única do Better Auth no servidor.
const global = globalThis as unknown as { __jardisAuth?: AuthJardis };

export function obterAuth(): AuthJardis {
  global.__jardisAuth ??= criarAuth(obterBanco());
  return global.__jardisAuth;
}
