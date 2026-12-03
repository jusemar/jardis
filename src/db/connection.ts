// Conexão com o PostgreSQL exclusivo do Jardis (papel jardis_app, sujeito ao RLS).
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema";

export type BancoJardis = NodePgDatabase<typeof schema>;
export type TransacaoJardis = Parameters<
  Parameters<BancoJardis["transaction"]>[0]
>[0];

/** Escopo de segurança aplicado a cada transação (lido pelas políticas de RLS). */
export type EscopoBanco = {
  usuarioId: string | null;
  contextoId: string | null;
  /**
   * "geral" = conversa integrada (contexto nulo): o RLS libera os contextos com vínculo ativo SÓ se o
   * banco confirmar a autorização transversal explícita do usuário (Etapa 11). Padrão: "contexto".
   */
  modo?: "contexto" | "geral";
};

export function criarBanco(url: string): { db: BancoJardis; pool: Pool } {
  if (!/@(127\.0\.0\.1|localhost):/.test(url)) {
    // Nesta etapa o Jardis só usa PostgreSQL local (produção pendente de decisão).
    throw new Error(
      "Conexão recusada: apenas PostgreSQL local é permitido nesta etapa.",
    );
  }
  const pool = new Pool({ connectionString: url, max: 10 });
  return { db: drizzle(pool, { schema }), pool };
}

// Uma instância por processo (evita múltiplos pools no recarregamento do `next dev`).
const global = globalThis as unknown as {
  __jardisBanco?: ReturnType<typeof criarBanco>;
};

export function obterBanco(): BancoJardis {
  if (!global.__jardisBanco) {
    const url = process.env.DATABASE_URL;
    if (!url)
      throw new Error(
        "DATABASE_URL ausente (rode scripts/jardis-configurar-ambiente.sh).",
      );
    global.__jardisBanco = criarBanco(url);
  }
  return global.__jardisBanco.db;
}

/**
 * Executa `fn` numa transação com o usuário e o contexto informados ao PostgreSQL
 * (`set_config(..., true)` vale só para esta transação). Toda leitura e escrita de
 * dados por contexto deve passar por aqui.
 */
export async function comEscopo<T>(
  escopo: EscopoBanco,
  fn: (tx: TransacaoJardis) => Promise<T>,
  db: BancoJardis = obterBanco(),
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.usuario_id', ${escopo.usuarioId ?? ""}, true),
                 set_config('app.contexto_id', ${escopo.contextoId ?? ""}, true),
                 set_config('app.modo', ${escopo.modo ?? "contexto"}, true)`,
    );
    return fn(tx);
  });
}
