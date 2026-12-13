// Cria/remove os usuários FICTÍCIOS dos testes ponta a ponta no banco jardis_testes.
// Uso: JARDIS_E2E_SENHA=... npx tsx testes/e2e/preparar-usuarios.ts criar|remover
//  - proprietario.teste@exemplo.invalid: proprietário com autorização transversal e vínculo a todos os contextos
//  - restrito.teste@exemplo.invalid: usuário autorizado só na Netviu (sem conversa Geral)
import { config } from "dotenv";
import { inArray, sql } from "drizzle-orm";

import { criarBanco } from "@/db/connection";
import {
  contextos,
  perfisPlataforma,
  user,
  vinculosContexto,
} from "@/db/schema";
import { criarAuth } from "@/features/autenticacao/lib/criar-auth";

config({ path: ".env.local", quiet: true });
const URL = process.env.DATABASE_URL_MIGRACOES_TESTES ?? "";
if (!URL.includes("/jardis_testes"))
  throw new Error("Só no banco jardis_testes.");
const admin = criarBanco(URL);
const SENHA = process.env.JARDIS_E2E_SENHA ?? "";
export const EMAILS = {
  proprietario: "proprietario.teste@exemplo.invalid",
  restrito: "restrito.teste@exemplo.invalid",
};

async function remover() {
  await admin.db.delete(user).where(inArray(user.email, Object.values(EMAILS)));
  // Sobras de testes de provedores fariam o servidor de testes chamar serviços externos.
  await admin.db.execute(
    sql`truncate credenciais_provedores, configuracoes_plataforma`,
  );
  await admin.db.execute(
    sql`truncate entidades, entidade_apelidos, fatos, relacoes, conflitos_conhecimento, alteracoes_conhecimento, documentos_busca, indice_termos, notas_projetadas cascade`,
  );
}

async function criarUm(email: string, nome: string) {
  const ctx = await criarAuth(admin.db).$context;
  const u = await ctx.internalAdapter.createUser({
    email,
    name: nome,
    emailVerified: true,
  });
  await ctx.internalAdapter.linkAccount({
    userId: u.id,
    providerId: "credential",
    accountId: u.id,
    password: await ctx.password.hash(SENHA),
  });
  return u.id;
}

async function criar() {
  if (SENHA.length < 12)
    throw new Error("Defina JARDIS_E2E_SENHA (≥ 12 caracteres).");
  await remover();
  const todos = await admin.db.select().from(contextos);
  const dono = await criarUm(EMAILS.proprietario, "Proprietário Fictício");
  await admin.db
    .insert(perfisPlataforma)
    .values({
      usuarioId: dono,
      papel: "proprietario",
      acessoTransversal: true,
    });
  await admin.db
    .insert(vinculosContexto)
    .values(
      todos.map((c) => ({
        usuarioId: dono,
        contextoId: c.id,
        papel: "administrador" as const,
      })),
    );
  const restrito = await criarUm(EMAILS.restrito, "Usuário Restrito Fictício");
  await admin.db
    .insert(perfisPlataforma)
    .values({ usuarioId: restrito, papel: "usuario_autorizado" });
  await admin.db.insert(vinculosContexto).values({
    usuarioId: restrito,
    contextoId: todos.find((c) => c.slug === "netviu")!.id,
    papel: "colaborador",
  });
}

const acao = process.argv[2];
(acao === "criar"
  ? criar()
  : acao === "remover"
    ? remover()
    : Promise.reject(new Error("criar|remover"))
)
  .then(() => console.log(`usuários fictícios: ${acao} ok`))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => admin.pool.end());
