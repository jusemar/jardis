// Testes de isolamento entre contextos (RLS no PostgreSQL), com o papel da aplicação.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import {
  conversas,
  mensagens,
  registrosAuditoria,
  vinculosContexto,
} from "@/db/schema";

import { admin, app, criarUsuario, idContexto, limpar } from "./apoio";

/** Confere a rejeição pelo motivo do PostgreSQL (o Drizzle embrulha o erro em `cause`). */
async function rejeitaCom(promessa: Promise<unknown>, motivo: RegExp) {
  await assert.rejects(promessa, (erro: Error & { cause?: Error }) => {
    const texto = `${erro.message} ${erro.cause?.message ?? ""}`;
    assert.match(texto, motivo);
    return true;
  });
}

let colaboradorNooo: string;
let adminNetviu: string;
let proprietario: string;
let nooo: string;
let netviu: string;
let conversaNetviu: string;

before(async () => {
  nooo = await idContexto("nooo");
  netviu = await idContexto("netviu");
  colaboradorNooo = await criarUsuario("usuario_autorizado", [
    { slug: "nooo", papel: "colaborador" },
  ]);
  adminNetviu = await criarUsuario("usuario_autorizado", [
    { slug: "netviu", papel: "administrador" },
  ]);
  proprietario = await criarUsuario("proprietario", [
    { slug: "nooo", papel: "administrador" },
    { slug: "netviu", papel: "administrador" },
  ]);
  conversaNetviu = await comEscopo(
    { usuarioId: adminNetviu, contextoId: netviu },
    async (tx) => {
      const [c] = await tx
        .insert(conversas)
        .values({
          contextoId: netviu,
          usuarioId: adminNetviu,
          titulo: "Campanha fictícia",
        })
        .returning();
      await tx
        .insert(mensagens)
        .values({
          conversaId: c.id,
          contextoId: netviu,
          papel: "usuario",
          conteudo: "Segredo fictício da Netviu",
        });
      return c.id;
    },
    app.db,
  );
});

after(limpar);

describe("isolamento entre empresas (RLS)", () => {
  test("o dono vê a própria conversa no contexto certo", async () => {
    const linhas = await comEscopo(
      { usuarioId: adminNetviu, contextoId: netviu },
      (tx) => tx.select().from(conversas),
      app.db,
    );
    assert.equal(linhas.length, 1);
  });

  test("o mesmo usuário NÃO vê a conversa se o contexto ativo for outro", async () => {
    const linhas = await comEscopo(
      { usuarioId: adminNetviu, contextoId: nooo },
      (tx) => tx.select().from(conversas),
      app.db,
    );
    assert.equal(linhas.length, 0);
  });

  test("colaborador da Nooo não lê conversas nem mensagens da Netviu, nem pelo id", async () => {
    for (const contextoId of [nooo, netviu]) {
      const c = await comEscopo(
        { usuarioId: colaboradorNooo, contextoId },
        (tx) =>
          tx.select().from(conversas).where(eq(conversas.id, conversaNetviu)),
        app.db,
      );
      const m = await comEscopo(
        { usuarioId: colaboradorNooo, contextoId },
        (tx) =>
          tx
            .select()
            .from(mensagens)
            .where(eq(mensagens.conversaId, conversaNetviu)),
        app.db,
      );
      assert.equal(c.length + m.length, 0);
    }
  });

  test("colaborador da Nooo não consegue criar conversa na Netviu (WITH CHECK)", async () => {
    await rejeitaCom(
      comEscopo(
        { usuarioId: colaboradorNooo, contextoId: netviu },
        (tx) =>
          tx
            .insert(conversas)
            .values({ contextoId: netviu, usuarioId: colaboradorNooo }),
        app.db,
      ),
      /row-level security/,
    );
  });

  test("não dá para gravar conversa em nome de outro usuário", async () => {
    await rejeitaCom(
      comEscopo(
        { usuarioId: colaboradorNooo, contextoId: nooo },
        (tx) =>
          tx
            .insert(conversas)
            .values({ contextoId: nooo, usuarioId: adminNetviu }),
        app.db,
      ),
      /row-level security/,
    );
  });

  test("não dá para inserir mensagem numa conversa de outra empresa", async () => {
    await rejeitaCom(
      comEscopo(
        { usuarioId: colaboradorNooo, contextoId: nooo },
        (tx) =>
          tx
            .insert(mensagens)
            .values({
              conversaId: conversaNetviu,
              contextoId: nooo,
              papel: "usuario",
              conteudo: "x",
            }),
        app.db,
      ),
      /row-level security|foreign key/,
    );
  });

  test("alterar e apagar dados de outra empresa não afeta nenhuma linha", async () => {
    const r = await comEscopo(
      { usuarioId: colaboradorNooo, contextoId: netviu },
      async (tx) => {
        const u = await tx
          .update(conversas)
          .set({ titulo: "invadido" })
          .where(eq(conversas.id, conversaNetviu))
          .returning();
        const d = await tx
          .delete(mensagens)
          .where(eq(mensagens.conversaId, conversaNetviu))
          .returning();
        return u.length + d.length;
      },
      app.db,
    );
    assert.equal(r, 0);
    const [c] = await admin.db
      .select()
      .from(conversas)
      .where(eq(conversas.id, conversaNetviu));
    assert.equal(c.titulo, "Campanha fictícia");
  });

  test("sem escopo (variáveis vazias) nada é visível", async () => {
    const linhas = await comEscopo(
      { usuarioId: null, contextoId: null },
      (tx) => tx.select().from(conversas),
      app.db,
    );
    assert.equal(linhas.length, 0);
  });

  test("nem o proprietário lê conversas privadas de outro usuário", async () => {
    const linhas = await comEscopo(
      { usuarioId: proprietario, contextoId: netviu },
      (tx) => tx.select().from(conversas),
      app.db,
    );
    assert.equal(linhas.length, 0);
  });

  test("vínculo desativado corta o acesso imediatamente", async () => {
    await admin.db
      .update(vinculosContexto)
      .set({ ativo: false })
      .where(eq(vinculosContexto.usuarioId, adminNetviu));
    const linhas = await comEscopo(
      { usuarioId: adminNetviu, contextoId: netviu },
      (tx) => tx.select().from(conversas),
      app.db,
    );
    await admin.db
      .update(vinculosContexto)
      .set({ ativo: true })
      .where(eq(vinculosContexto.usuarioId, adminNetviu));
    assert.equal(linhas.length, 0);
  });
});

describe("papéis e auditoria", () => {
  test("usuário comum não altera os próprios vínculos (nem se promove)", async () => {
    const r = await comEscopo(
      { usuarioId: colaboradorNooo, contextoId: null },
      (tx) =>
        tx
          .update(vinculosContexto)
          .set({ papel: "administrador" })
          .where(eq(vinculosContexto.usuarioId, colaboradorNooo))
          .returning(),
      app.db,
    );
    assert.equal(r.length, 0);
    await rejeitaCom(
      comEscopo(
        { usuarioId: colaboradorNooo, contextoId: null },
        (tx) =>
          tx
            .insert(vinculosContexto)
            .values({
              usuarioId: colaboradorNooo,
              contextoId: netviu,
              papel: "administrador",
            }),
        app.db,
      ),
      /row-level security/,
    );
  });

  test("o proprietário administra vínculos", async () => {
    const r = await comEscopo(
      { usuarioId: proprietario, contextoId: null },
      (tx) =>
        tx
          .select()
          .from(vinculosContexto)
          .where(eq(vinculosContexto.usuarioId, colaboradorNooo)),
      app.db,
    );
    assert.equal(r.length, 1);
  });

  test("auditoria: todos inserem, só o proprietário lê, ninguém altera ou apaga", async () => {
    await comEscopo(
      { usuarioId: colaboradorNooo, contextoId: null },
      (tx) =>
        tx
          .insert(registrosAuditoria)
          .values({
            usuarioId: colaboradorNooo,
            acao: "teste.isolamento",
            resultado: "permitido",
          }),
      app.db,
    );
    const vistoColaborador = await comEscopo(
      { usuarioId: colaboradorNooo, contextoId: null },
      (tx) => tx.select().from(registrosAuditoria),
      app.db,
    );
    const vistoProprietario = await comEscopo(
      { usuarioId: proprietario, contextoId: null },
      (tx) =>
        tx
          .select()
          .from(registrosAuditoria)
          .where(eq(registrosAuditoria.acao, "teste.isolamento")),
      app.db,
    );
    assert.equal(vistoColaborador.length, 0);
    assert.ok(vistoProprietario.length >= 1);
    await rejeitaCom(
      comEscopo(
        { usuarioId: proprietario, contextoId: null },
        (tx) => tx.delete(registrosAuditoria),
        app.db,
      ),
      /permission denied/,
    );
    await rejeitaCom(
      comEscopo(
        { usuarioId: proprietario, contextoId: null },
        (tx) => tx.update(registrosAuditoria).set({ acao: "x" }),
        app.db,
      ),
      /permission denied/,
    );
    await admin.db
      .delete(registrosAuditoria)
      .where(eq(registrosAuditoria.acao, "teste.isolamento"));
  });

  test("o papel da aplicação não consegue desligar o RLS", async () => {
    await rejeitaCom(
      app.db.execute(sql`alter table conversas disable row level security`),
      /must be owner/,
    );
    const [r] = (
      await app.db.execute(
        sql`select rolbypassrls from pg_roles where rolname = current_user`,
      )
    ).rows as Array<{ rolbypassrls: boolean }>;
    assert.equal(r.rolbypassrls, false);
  });
});
