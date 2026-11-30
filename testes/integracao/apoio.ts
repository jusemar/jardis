// Apoio dos testes de integração: SEMPRE no banco jardis_testes, com dados fictícios.
import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { eq, inArray } from "drizzle-orm";

import { criarBanco } from "@/db/connection";
import {
  contextos,
  perfisPlataforma,
  user,
  vinculosContexto,
} from "@/db/schema";

config({ path: ".env.local", quiet: true });

function url(nome: "DATABASE_URL_TESTES" | "DATABASE_URL_MIGRACOES_TESTES") {
  const valor = process.env[nome];
  if (!valor || !valor.includes("/jardis_testes"))
    throw new Error(`${nome} precisa apontar para jardis_testes.`);
  return valor;
}

/** Conexão como a APLICAÇÃO (jardis_app, sujeita ao RLS). */
export const app = criarBanco(url("DATABASE_URL_TESTES"));
/** Conexão administrativa (dona das tabelas) só para preparar e limpar os dados. */
export const admin = criarBanco(url("DATABASE_URL_MIGRACOES_TESTES"));

const criados: string[] = [];

export async function idContexto(slug: string) {
  const [c] = await admin.db
    .select({ id: contextos.id })
    .from(contextos)
    .where(eq(contextos.slug, slug));
  if (!c)
    throw new Error(
      `Contexto ${slug} ausente (rode npm run db:semear -- --testes).`,
    );
  return c.id;
}

/** Cria um usuário fictício com perfil e vínculos. */
export async function criarUsuario(
  papel: "proprietario" | "usuario_autorizado",
  vinculos: Array<{ slug: string; papel: "administrador" | "colaborador" }>,
) {
  const id = `teste-${randomUUID()}`;
  criados.push(id);
  await admin.db
    .insert(user)
    .values({
      id,
      name: `Fictício ${id.slice(6, 12)}`,
      email: `${id}@exemplo.invalid`,
    });
  await admin.db.insert(perfisPlataforma).values({ usuarioId: id, papel });
  for (const v of vinculos) {
    await admin.db
      .insert(vinculosContexto)
      .values({
        usuarioId: id,
        contextoId: await idContexto(v.slug),
        papel: v.papel,
      });
  }
  return id;
}

/** Remove os usuários criados (as conversas e mensagens vão junto, em cascata). */
export async function limpar() {
  if (criados.length)
    await admin.db.delete(user).where(inArray(user.id, criados));
  await app.pool.end();
  await admin.pool.end();
}
