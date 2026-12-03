// Cria (de forma idempotente) os contextos iniciais de DEMONSTRAÇÃO, todos fictícios.
// Uso: npm run db:semear [-- --testes]
import { eq } from "drizzle-orm";

import { contextos, perfisPlataforma, vinculosContexto } from "@/db/schema";
import { CONTEXTOS_INICIAIS } from "@/features/contextos/constants/contextos-iniciais";

import { alvoDosArgumentos, bancoAdmin } from "./lib-banco-admin";

async function main() {
  const alvo = alvoDosArgumentos();
  const { db, pool } = bancoAdmin(alvo);
  for (const c of CONTEXTOS_INICIAIS) {
    await db
      .insert(contextos)
      .values({ ...c, ficticio: true })
      .onConflictDoNothing({ target: contextos.slug });
  }
  // O proprietário fica vinculado a TODOS os contextos (inclusive os adicionados depois, como o Jaaa).
  const proprietarios = await db
    .select({ id: perfisPlataforma.usuarioId })
    .from(perfisPlataforma)
    .where(eq(perfisPlataforma.papel, "proprietario"));
  const todos = await db.select({ id: contextos.id }).from(contextos);
  for (const p of proprietarios)
    for (const c of todos)
      await db
        .insert(vinculosContexto)
        .values({ usuarioId: p.id, contextoId: c.id, papel: "administrador" })
        .onConflictDoNothing();
  const total = await db.$count(contextos);
  console.log(`Contextos de demonstração conferidos em ${alvo}: ${total}.`);
  await pool.end();
}

main().catch((erro) => {
  console.error(erro instanceof Error ? erro.message : erro);
  process.exit(1);
});
