// Aplica as migrations versionadas (pasta drizzle/) com o papel DONO (jardis_migracao).
// Uso: tsx scripts/db-migrar.ts [desenvolvimento|testes]
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

config({ path: ".env.local", quiet: true });

const alvo = process.argv[2] ?? "desenvolvimento";
const url =
  alvo === "testes"
    ? process.env.DATABASE_URL_MIGRACOES_TESTES
    : process.env.DATABASE_URL_MIGRACOES;
if (!url) throw new Error(`URL de migração ausente para "${alvo}".`);
if (!/@127\.0\.0\.1:|@localhost:/.test(url))
  throw new Error("Recusado: migrations só no PostgreSQL local.");

async function main() {
  const pool = new Pool({ connectionString: url, max: 1 });
  await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  await pool.end();
  console.log(`Migrations aplicadas em ${alvo}.`);
}

main().catch((erro) => {
  console.error(erro instanceof Error ? erro.message : erro);
  process.exit(1);
});
