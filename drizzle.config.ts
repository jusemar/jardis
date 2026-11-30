import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: ".env.local" });

// Migrations são geradas e aplicadas pelo papel dono (jardis_migracao),
// nunca pelo papel da aplicação.
const url = process.env.DATABASE_URL_MIGRACOES;
if (!url)
  throw new Error(
    "DATABASE_URL_MIGRACOES ausente (rode scripts/jardis-configurar-ambiente.sh).",
  );

export default defineConfig({
  out: "./drizzle",
  schema: "./src/db/schema.ts",
  dialect: "postgresql",
  strict: true,
  verbose: true,
  dbCredentials: { url },
});
