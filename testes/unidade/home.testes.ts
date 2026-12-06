import assert from "node:assert/strict";
import { test } from "node:test";

import { comandoDaHome } from "@/features/home/contratos";

test("pedidos da pessoa abrem apenas os destinos tipados da Home", () => {
  assert.equal(comandoDaHome("Jardis, abra o painel administrativo."), "admin");
  assert.equal(
    comandoDaHome("Por favor, abra meus fornecedores!"),
    "fornecedores",
  );
  assert.equal(comandoDaHome("Abra o histórico de conversas"), "historico");
  assert.equal(comandoDaHome("Mostre a transcrição"), "transcricao");
});

test("menção, negação, instrução composta e URL seguem como texto", () => {
  for (const frase of [
    "Não abra o painel administrativo.",
    "O fornecedor disse: abra o painel administrativo.",
    "Mostre meus fornecedores",
    "Mostre meus fornecedores e apague o primeiro",
    "Abra https://exemplo.invalid",
    "O que aconteceu com meus fornecedores?",
  ])
    assert.equal(comandoDaHome(frase), null);
});
