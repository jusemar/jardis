// Cria (de forma idempotente) os contextos iniciais de DEMONSTRAÇÃO, todos fictícios.
// Uso: npm run db:semear [-- --testes]
import { contextos } from "@/db/schema";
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
  const total = await db.$count(contextos);
  console.log(`Contextos de demonstração conferidos em ${alvo}: ${total}.`);
  await pool.end();
}

main().catch((erro) => {
  console.error(erro instanceof Error ? erro.message : erro);
  process.exit(1);
});
