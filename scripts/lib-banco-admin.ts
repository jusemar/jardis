// Conexão administrativa (papel dono, jardis_migracao) para scripts de bootstrap.
// Não é usada pela aplicação web.
import { config } from "dotenv";

import { criarBanco } from "@/db/connection";

config({ path: ".env.local", quiet: true });

export function bancoAdmin(alvo: "desenvolvimento" | "testes") {
  const url =
    alvo === "testes"
      ? process.env.DATABASE_URL_MIGRACOES_TESTES
      : process.env.DATABASE_URL_MIGRACOES;
  if (!url) throw new Error(`URL administrativa ausente para "${alvo}".`);
  return criarBanco(url);
}

export function alvoDosArgumentos(): "desenvolvimento" | "testes" {
  return process.argv.includes("--testes") ? "testes" : "desenvolvimento";
}
