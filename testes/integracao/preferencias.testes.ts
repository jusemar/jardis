// Preferências individuais: cada usuário só lê e altera a própria (RLS), com dados fictícios.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { comEscopo } from "@/db/connection";
import { preferenciasUsuario } from "@/db/schema";

import { app, criarUsuario, limpar } from "./apoio";

let a: string;
let b: string;
before(async () => {
  a = await criarUsuario("usuario_autorizado", [
    { slug: "nooo", papel: "colaborador" },
  ]);
  b = await criarUsuario("usuario_autorizado", [
    { slug: "netviu", papel: "colaborador" },
  ]);
  await comEscopo(
    { usuarioId: a, contextoId: null },
    (tx) =>
      tx
        .insert(preferenciasUsuario)
        .values({ usuarioId: a, modoFimDaFala: "muito_pausado" }),
    app.db,
  );
});
after(limpar);

test("usuário lê a própria preferência e não vê a dos outros", async () => {
  const deA = await comEscopo(
    { usuarioId: a, contextoId: null },
    (tx) => tx.select().from(preferenciasUsuario),
    app.db,
  );
  const deB = await comEscopo(
    { usuarioId: b, contextoId: null },
    (tx) => tx.select().from(preferenciasUsuario),
    app.db,
  );
  assert.equal(deA.length, 1);
  assert.equal(deA[0].modoFimDaFala, "muito_pausado");
  assert.equal(deB.length, 0);
});

test("usuário não grava preferência em nome de outro", async () => {
  await assert.rejects(
    comEscopo(
      { usuarioId: b, contextoId: null },
      (tx) =>
        tx
          .insert(preferenciasUsuario)
          .values({ usuarioId: a, modoFimDaFala: "rapido" }),
      app.db,
    ),
    (e: Error & { cause?: Error }) =>
      /row-level security/.test(`${e.message} ${e.cause?.message}`),
  );
  const alteradas = await comEscopo(
    { usuarioId: b, contextoId: null },
    (tx) =>
      tx
        .update(preferenciasUsuario)
        .set({ modoFimDaFala: "rapido" })
        .returning(),
    app.db,
  );
  assert.equal(alteradas.length, 0);
});

test("o banco recusa modo ou silêncio inválidos", async () => {
  await assert.rejects(
    comEscopo(
      { usuarioId: b, contextoId: null },
      (tx) =>
        tx.insert(preferenciasUsuario).values({
          usuarioId: b,
          modoFimDaFala: "personalizado",
          silencioPersonalizadoMs: 9000,
        }),
      app.db,
    ),
  );
});
