// Configuração inicial da conta do PROPRIETÁRIO (executar uma única vez).
//   npm run proprietario:configurar
// Pede e-mail, nome e senha no terminal (a senha não aparece). Não há senha padrão
// nem credencial no código. Recusa se já existir um proprietário.
// Para testes automatizados: `-- --testes` (banco jardis_testes) com as respostas na entrada padrão.
import { createInterface } from "node:readline";

import { eq } from "drizzle-orm";
import { z } from "zod";

import {
  contextos,
  perfisPlataforma,
  user,
  vinculosContexto,
} from "@/db/schema";
import {
  SENHA_MAXIMA,
  SENHA_MINIMA,
} from "@/features/autenticacao/constants/senha";
import { criarAuth } from "@/features/autenticacao/lib/criar-auth";

import { alvoDosArgumentos, bancoAdmin } from "./lib-banco-admin";

const esquema = z.object({
  email: z.email("E-mail inválido.").max(200),
  nome: z.string().trim().min(2, "Nome muito curto.").max(100),
  senha: z
    .string()
    .min(
      SENHA_MINIMA,
      `A senha precisa de pelo menos ${SENHA_MINIMA} caracteres.`,
    )
    .max(SENHA_MAXIMA),
});

/** Lê uma linha; com `oculta`, não ecoa o que é digitado (terminal interativo). */
function perguntar(texto: string, oculta = false): Promise<string> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: process.stdin.isTTY,
  });
  if (oculta && process.stdin.isTTY) {
    const saida = rl as unknown as { _writeToOutput: (s: string) => void };
    saida._writeToOutput = (s: string) => {
      if (s.startsWith(texto)) process.stdout.write(texto);
    };
  }
  return new Promise((resolve) =>
    rl.question(texto, (resposta) => {
      rl.close();
      if (oculta && process.stdin.isTTY) process.stdout.write("\n");
      resolve(resposta.trim());
    }),
  );
}

async function lerEntradas() {
  if (!process.stdin.isTTY) {
    // Entrada não interativa (testes): três linhas — e-mail, nome e senha.
    const linhas: string[] = [];
    const rl = createInterface({ input: process.stdin });
    for await (const linha of rl) linhas.push(linha);
    const [email = "", nome = "", senha = ""] = linhas;
    return { email, nome, senha, confirmacao: senha };
  }
  const email = await perguntar("E-mail do proprietário: ");
  const nome = await perguntar("Nome: ");
  const senha = await perguntar(
    `Senha (mín. ${SENHA_MINIMA} caracteres): `,
    true,
  );
  const confirmacao = await perguntar("Repita a senha: ", true);
  return { email, nome, senha, confirmacao };
}

async function main() {
  const alvo = alvoDosArgumentos();
  const { db, pool } = bancoAdmin(alvo);
  try {
    const existente = await db.$count(
      perfisPlataforma,
      eq(perfisPlataforma.papel, "proprietario"),
    );
    if (existente > 0)
      throw new Error(
        "Já existe um proprietário configurado. Nada foi alterado.",
      );
    if ((await db.$count(contextos)) === 0)
      throw new Error("Rode antes: npm run db:semear");

    const entradas = await lerEntradas();
    if (entradas.senha !== entradas.confirmacao)
      throw new Error("As senhas não conferem.");
    const dados = esquema.parse(entradas);
    const email = dados.email.toLowerCase();
    if ((await db.$count(user, eq(user.email, email))) > 0)
      throw new Error("E-mail já cadastrado.");

    // Cria usuário e credencial pelo próprio Better Auth (mesmo hash de senha do login).
    const ctx = await criarAuth(db).$context;
    const hash = await ctx.password.hash(dados.senha);
    const novo = await ctx.internalAdapter.createUser({
      email,
      name: dados.nome,
      emailVerified: true,
    });
    await ctx.internalAdapter.linkAccount({
      userId: novo.id,
      providerId: "credential",
      accountId: novo.id,
      password: hash,
    });

    await db.transaction(async (tx) => {
      await tx
        .insert(perfisPlataforma)
        .values({
          usuarioId: novo.id,
          papel: "proprietario",
          acessoTransversal: true, // conversa Geral: autorização transversal explícita
        });
      const todos = await tx
        .select({ id: contextos.id, slug: contextos.slug })
        .from(contextos);
      await tx.insert(vinculosContexto).values(
        todos.map((c) => ({
          usuarioId: novo.id,
          contextoId: c.id,
          papel: "administrador" as const,
        })),
      );
      await tx
        .update(contextos)
        .set({ donoUsuarioId: novo.id })
        .where(eq(contextos.slug, "pessoal"));
    });
    console.log(
      `Proprietário configurado em ${alvo}: ${email} (vinculado a todos os contextos).`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((erro) => {
  console.error(
    erro instanceof z.ZodError
      ? erro.issues.map((i) => i.message).join(" ")
      : (erro as Error).message,
  );
  process.exit(1);
});
