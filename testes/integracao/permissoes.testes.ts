// Regras puras de autorização (sem banco).
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  capacidadesDoAgente,
  permissoesEfetivas,
} from "@/features/autenticacao/lib/permissoes";

describe("permissões efetivas", () => {
  test("proprietário com vínculo tem controle máximo", () => {
    const p = permissoesEfetivas("proprietario", "administrador");
    for (const x of [
      "conversas:usar",
      "auditoria:ver",
      "usuarios:gerenciar",
      "motores:configurar",
    ] as const)
      assert.ok(p.has(x));
  });
  test("sem vínculo com o contexto, ninguém conversa nele (nem o proprietário)", () => {
    assert.equal(
      permissoesEfetivas("proprietario", null).has("conversas:usar"),
      false,
    );
    assert.equal(
      permissoesEfetivas("usuario_autorizado", null).has("conversas:usar"),
      false,
    );
  });
  test("colaborador conversa, mas não gerencia usuários nem vê auditoria", () => {
    const p = permissoesEfetivas("usuario_autorizado", "colaborador");
    assert.ok(p.has("conversas:usar"));
    assert.equal(p.has("usuarios:gerenciar"), false);
    assert.equal(p.has("auditoria:ver"), false);
  });
});

describe("agente nunca excede o usuário", () => {
  test("usuário sem permissão de conversar → agente sem capacidades", () => {
    assert.deepEqual(
      capacidadesDoAgente(
        ["conversar"],
        permissoesEfetivas("usuario_autorizado", null),
      ),
      [],
    );
  });
  test("usuário com permissão → só o que foi pedido e permitido", () => {
    assert.deepEqual(
      capacidadesDoAgente(
        ["conversar"],
        permissoesEfetivas("usuario_autorizado", "colaborador"),
      ),
      ["conversar"],
    );
  });
});
