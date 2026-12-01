// Comprimento mínimo da senha (8): Better Auth e script do proprietário, no banco jardis_testes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { perfisPlataforma, user } from "@/db/schema";
import {
  SENHA_MAXIMA,
  SENHA_MINIMA,
} from "@/features/autenticacao/constants/senha";
import { criarAuth } from "@/features/autenticacao/lib/criar-auth";

import { admin, limpar } from "./apoio";

const EMAIL = "proprietario.senha@exemplo.invalid";

function configurar(senha: string) {
  return spawnSync(
    "npx",
    ["tsx", "scripts/configurar-proprietario.ts", "--testes"],
    {
      input: `${EMAIL}\nProprietário Fictício\n${senha}\n`,
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "--conditions=react-server" },
    },
  );
}

after(async () => {
  await admin.db.delete(user).where(eq(user.email, EMAIL));
  await limpar();
});

describe("senha mínima de 8 caracteres", () => {
  test("Better Auth configurado com 8 a 128", () => {
    const opcoes = criarAuth(admin.db).options.emailAndPassword;
    assert.equal(SENHA_MINIMA, 8);
    assert.equal(opcoes?.minPasswordLength, 8);
    assert.equal(opcoes?.maxPasswordLength, SENHA_MAXIMA);
  });

  test("script recusa 7 caracteres e aceita 8", async () => {
    const existente = await admin.db.$count(
      perfisPlataforma,
      eq(perfisPlataforma.papel, "proprietario"),
    );
    assert.equal(
      existente,
      0,
      "o banco de testes deve começar sem proprietário",
    );

    const curta = configurar("abc4567");
    assert.notEqual(curta.status, 0);
    assert.match(curta.stderr, /pelo menos 8 caracteres/);
    assert.equal(await admin.db.$count(user, eq(user.email, EMAIL)), 0);

    const valida = configurar("abc45678");
    assert.equal(valida.status, 0, valida.stderr);
    assert.equal(await admin.db.$count(user, eq(user.email, EMAIL)), 1);
  });
});
