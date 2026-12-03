// Preferência "Fim da fala": valores de cada modo e validação no servidor.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { silencioDaPreferencia } from "@/features/preferencias/lib/fim-da-fala";
import { esquemaFimDaFala } from "@/features/preferencias/schemas/fim-da-fala";

describe("fim da fala", () => {
  test("cada modo usa o silêncio definido pelo proprietário", () => {
    const s = (
      modo: Parameters<typeof silencioDaPreferencia>[0]["modo"],
      ms: number | null = null,
    ) => silencioDaPreferencia({ modo, silencioPersonalizadoMs: ms });
    assert.equal(s("rapido"), 800);
    assert.equal(s("normal"), 1500);
    assert.equal(s("pausado"), 2000);
    assert.equal(s("muito_pausado"), 3000);
    assert.equal(s("personalizado", 3700), 3700);
    assert.equal(s("manual"), null);
  });

  test("personalizado aceita só de 0,5 a 5 s", () => {
    assert.equal(
      esquemaFimDaFala.safeParse({
        modo: "personalizado",
        silencioPersonalizadoMs: 400,
      }).success,
      false,
    );
    assert.equal(
      esquemaFimDaFala.safeParse({
        modo: "personalizado",
        silencioPersonalizadoMs: 5100,
      }).success,
      false,
    );
    assert.equal(
      esquemaFimDaFala.safeParse({
        modo: "personalizado",
        silencioPersonalizadoMs: 500,
      }).success,
      true,
    );
    assert.equal(
      esquemaFimDaFala.safeParse({
        modo: "outro",
        silencioPersonalizadoMs: null,
      }).success,
      false,
    );
  });

  test("fora do personalizado o valor numérico é descartado", () => {
    const r = esquemaFimDaFala.parse({
      modo: "rapido",
      silencioPersonalizadoMs: 4000,
    });
    assert.equal(r.silencioPersonalizadoMs, null);
  });
});
