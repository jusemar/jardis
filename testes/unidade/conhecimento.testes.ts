// Regras puras do conhecimento (Etapa 11): texto PT-BR, ancoragem contra alucinação, interpretação
// transversal, credenciais e formato das notas do Obsidian. Dados fictícios.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  classificarCerteza,
  contextosMencionados,
  ehContinuacao,
  ehPergunta,
  ehPerguntaDireta,
  interpretarSolicitacao,
  temSinaisDeConhecimento,
} from "@/features/conhecimento/lib/interpretar";
import { contemCredencial } from "@/features/conhecimento/lib/segredos";
import {
  chaveEntidade,
  nomeAncorado,
  numerosNoTexto,
  radical,
  tokenizar,
} from "@/features/conhecimento/lib/texto";
import {
  contatosNoTexto,
  validarPropostas,
} from "@/features/conhecimento/lib/validar";
import { lerValorDigitado } from "@/features/conhecimento/lib/valores";
import {
  lerNota,
  renderizarNota,
  separarRotulo,
} from "@/features/conhecimento/obsidian/formato";
import type { PropostaRegistro } from "@/features/conhecimento/types/conhecimento";

const CONTEXTOS = [
  { id: "1", slug: "nooo", nome: "Nooo" },
  { id: "2", slug: "netviu", nome: "Netviu" },
  { id: "3", slug: "vincis", nome: "Vincis" },
  { id: "4", slug: "jaaa", nome: "Jaaa" },
  { id: "5", slug: "pessoal", nome: "Pessoal" },
];

const vazia: PropostaRegistro = {
  fornecedor: null,
  produto: null,
  preco_reais: null,
  preco_anterior_reais: null,
  pedido_minimo_unidades: null,
  prazo_entrega_dias: null,
  prazo_dias_uteis: null,
  condicao_pagamento: null,
  disponibilidade: null,
  telefone: null,
  email: null,
};

const HORIZONTE =
  "Jardis, a Distribuidora Horizonte fornece kits de transmissão para CG 160 por R$ 85, com pedido mínimo de 20 unidades e entrega em três dias úteis.";

describe("texto em português", () => {
  test("radical leve de plurais", () => {
    assert.equal(radical("kits"), "kit");
    assert.equal(radical("fornecedores"), "fornecedor");
    assert.equal(radical("transmissoes"), "transmissao");
    assert.equal(radical("160"), "160");
  });
  test("tokenização remove palavras irrelevantes e acentos", () => {
    assert.deepEqual(tokenizar("Qual é o preço dos kits de transmissão?"), [
      "preco",
      "kit",
      "transmissao",
    ]);
  });
  test("chave de produto é a mesma com variações de escrita (sem duplicar)", () => {
    assert.equal(
      chaveEntidade("produto", "kits de transmissão para CG 160"),
      chaveEntidade("produto", "Kit de Transmissão CG 160"),
    );
  });
  test("chave de fornecedor ignora artigo e sufixo jurídico, mas diferencia nomes parecidos", () => {
    assert.equal(
      chaveEntidade("fornecedor", "A Distribuidora Horizonte Ltda"),
      "distribuidora horizonte",
    );
    assert.notEqual(
      chaveEntidade("fornecedor", "Horizonte Autopeças"),
      chaveEntidade("fornecedor", "Distribuidora Horizonte"),
    );
  });
  test("números por algarismos (formato brasileiro) e por extenso", () => {
    const n = numerosNoTexto(
      "R$ 1.234,56, 39,90, três dias, vinte e cinco unidades, cento e vinte",
    );
    for (const v of [1234.56, 39.9, 3, 25, 120])
      assert.ok(n.includes(v), `faltou ${v} em ${n}`);
  });
  test("nome ancorado aceita plural/singular, recusa o que não foi dito", () => {
    assert.ok(nomeAncorado("kit de transmissão para CG 160", HORIZONTE));
    assert.ok(!nomeAncorado("Distribuidora Fantasma", HORIZONTE));
  });
});

describe("validação com ancoragem (o modelo não inventa conhecimento)", () => {
  test("proposta correta vira 3 fatos (preço, pedido mínimo, prazo em dias úteis)", () => {
    const { fatos, rejeitados } = validarPropostas(
      [
        {
          ...vazia,
          fornecedor: "Distribuidora Horizonte",
          produto: "kits de transmissão para CG 160",
          preco_reais: 85,
          pedido_minimo_unidades: 20,
          prazo_entrega_dias: 3,
          prazo_dias_uteis: true,
        },
      ],
      HORIZONTE,
    );
    assert.deepEqual(rejeitados, []);
    assert.deepEqual(
      fatos.map((f) => [
        f.atributo,
        f.valor.valor,
        f.valor.unidade ?? f.valor.moeda,
      ]),
      [
        ["preco", 85, "BRL"],
        ["pedido_minimo", 20, "unidades"],
        ["prazo_entrega", 3, "dias_uteis"],
      ],
    );
  });
  test("fornecedor, número e e-mail inventados são rejeitados", () => {
    const { fatos, rejeitados } = validarPropostas(
      [
        {
          ...vazia,
          fornecedor: "Distribuidora Fantasma",
          produto: "kit",
          preco_reais: 85,
        },
        {
          ...vazia,
          fornecedor: "Distribuidora Horizonte",
          produto: "kits de transmissão",
          preco_reais: 50,
          email: "x@fantasma.exemplo",
        },
      ],
      HORIZONTE,
    );
    assert.equal(fatos.length, 0);
    assert.ok(rejeitados.some((r) => r.motivo.includes("Fantasma")));
    assert.ok(rejeitados.some((r) => r.motivo.includes("50")));
    assert.ok(rejeitados.some((r) => r.campo === "email"));
  });
  test('"Jardis" e nomes de empresas do ecossistema nunca viram fornecedor', () => {
    const { fatos } = validarPropostas(
      [
        {
          ...vazia,
          fornecedor: "Jardis",
          produto: "kits de transmissão",
          preco_reais: 85,
        },
      ],
      HORIZONTE,
    );
    assert.equal(fatos.length, 0);
  });
  test("atualização guarda o valor anterior declarado", () => {
    const texto =
      "O fornecedor Horizonte aumentou o preço do kit de R$ 85 para R$ 92. O prazo agora é de cinco dias.";
    const { fatos } = validarPropostas(
      [
        {
          ...vazia,
          fornecedor: "Horizonte",
          produto: "kit",
          preco_reais: 92,
          preco_anterior_reais: 85,
          prazo_entrega_dias: 5,
        },
      ],
      texto,
    );
    const preco = fatos.find((f) => f.atributo === "preco")!;
    assert.equal(preco.valor.valor, 92);
    assert.equal(preco.anteriorDeclarado?.valor, 85);
    assert.equal(
      fatos.find((f) => f.atributo === "prazo_entrega")!.valor.unidade,
      "dias",
    );
  });
  test("mensagem com credencial não gera nenhum fato", () => {
    const texto =
      "A senha do portal da Distribuidora Horizonte é Xy9!abc e o preço do kit é R$ 85";
    const { fatos } = validarPropostas(
      [
        {
          ...vazia,
          fornecedor: "Distribuidora Horizonte",
          produto: "kit",
          preco_reais: 85,
        },
      ],
      texto,
    );
    assert.equal(fatos.length, 0);
    assert.ok(contemCredencial(texto));
    assert.ok(contemCredencial("token: sk-abcdefghijklmnopqrstuv"));
    assert.ok(!contemCredencial("O prazo de entrega é de 5 dias"));
  });
  test("contatos extraídos por regra, sem modelo", () => {
    const c = contatosNoTexto(
      "O telefone é (00) 0000-1234 e o e-mail vendas@horizonte.exemplo.",
    );
    assert.deepEqual(c.emails, ["vendas@horizonte.exemplo"]);
    assert.equal(c.telefones[0], "(00) 0000-1234");
  });
});

describe("interpretação transversal (conversa Geral)", () => {
  test("exemplo do proprietário: Nooo (fornecedores, compras, catálogo) + Netviu (marketing para a Nooo)", () => {
    const i = interpretarSolicitacao(
      "Jardis, consulte os fornecedores da Nooo, compare os preços dos kits de transmissão, atualize as informações do catálogo e solicite à Netviu uma campanha de divulgação dos produtos mais competitivos.",
      CONTEXTOS,
    );
    assert.deepEqual(new Set(i.empresas), new Set(["Nooo", "Netviu"]));
    const por = Object.fromEntries(i.tarefas.map((t) => [t.dominio, t]));
    assert.equal(por.fornecedores.responsavel, "Nooo");
    assert.equal(por.catalogo.responsavel, "Nooo");
    assert.equal(por.marketing.responsavel, "Netviu");
    assert.equal(por.marketing.para, "Nooo");
    assert.ok(i.pergunta);
  });
  test("empresas citadas pelo nome (e só as autorizadas)", () => {
    assert.deepEqual(
      contextosMencionados("E na Vincis?", CONTEXTOS).map((c) => c.slug),
      ["vincis"],
    );
    assert.deepEqual(
      contextosMencionados("E na Vincis?", CONTEXTOS.slice(0, 2)),
      [],
    );
  });
  test("pergunta, pedido, hipótese, terceiro e não confirmado", () => {
    assert.ok(ehPerguntaDireta("Qual o preço do kit?"));
    assert.ok(!ehPerguntaDireta("A Horizonte vende o kit por R$ 85."));
    assert.ok(ehPergunta("Compare os fornecedores do kit"));
    assert.equal(
      classificarCerteza("Acho que a Horizonte talvez faça desconto"),
      "hipotese",
    );
    assert.equal(
      classificarCerteza("A Boreal disse que o kit custa R$ 80"),
      "terceiro",
    );
    assert.equal(
      classificarCerteza("O kit custa R$ 80, mas não confirmou"),
      "nao_confirmado",
    );
    assert.equal(classificarCerteza(HORIZONTE), "afirmacao");
  });
  test("continuação do assunto só com marca de continuidade (sem arrastar contexto)", () => {
    assert.ok(ehContinuacao("e o prazo dela?"));
    assert.ok(ehContinuacao("E o telefone?"));
    assert.ok(ehContinuacao("qual o preço?"));
    assert.ok(
      !ehContinuacao(
        "Mudando de assunto: me dê uma dica rápida para organizar a semana.",
      ),
    );
    assert.ok(!ehContinuacao("Qual a capital da França?"));
  });
  test("porta barata do extrator: só com sinal comercial e algo concreto", () => {
    assert.ok(temSinaisDeConhecimento(HORIZONTE));
    assert.ok(!temSinaisDeConhecimento("Bom dia, Jardis! Tudo bem?"));
    assert.ok(!temSinaisDeConhecimento("Qual a capital da França?"));
  });
});

describe("notas do Obsidian", () => {
  const nota = renderizarNota({
    id: "00000000-0000-4000-8000-000000000001",
    tipo: "fornecedor",
    rotuloTipo: "Fornecedor",
    contexto: { slug: "nooo", nome: "Nooo" },
    nome: "Distribuidora Horizonte",
    apelidos: ["Distribuidora Horizonte", "Horizonte"],
    identificadores: {},
    versao: 3,
    atualizadoEm: new Date("2026-12-03T10:00:00Z"),
    origem: "conversa",
    confirmacao: "fornecido_proprietario",
    empresa: { caminho: "Empresas/Nooo/Nooo.md", nome: "Nooo" },
    dados: [
      { rotulo: "Kit X · Preço", valor: "R$ 92,00" },
      { rotulo: "E-mail", valor: "vendas@horizonte.exemplo" },
    ],
    relacoes: [
      {
        rotulo: "Fornece",
        chave: "fornece",
        alvo: { caminho: "Empresas/Nooo/Produtos/Kit X.md", nome: "Kit X" },
      },
    ],
    proveniencia: [],
    historico: ["03/12/2026 — Kit X · Preço: R$ 85,00 → R$ 92,00 (conversa)"],
    anotacoes: "Atende bem às sextas.",
  });
  test("renderização e leitura são inversas (dados, anotações, id)", () => {
    const lida = lerNota(nota.conteudo);
    assert.equal(
      lida.propriedades.jardis_id,
      "00000000-0000-4000-8000-000000000001",
    );
    assert.deepEqual(lida.dados, nota.dados);
    assert.equal(lida.anotacoes, "Atende bem às sextas.");
  });
  test("links com caminho completo (grafo sem ambiguidade entre empresas)", () => {
    assert.ok(nota.conteudo.includes("[[Empresas/Nooo/Produtos/Kit X|Kit X]]"));
    assert.ok(nota.conteudo.includes("[[Empresas/Nooo/Nooo|Nooo]]"));
  });
  test("CRLF do Windows é aceito", () => {
    assert.deepEqual(
      lerNota(nota.conteudo.replace(/\n/g, "\r\n")).dados,
      nota.dados,
    );
  });
  test("rótulo com produto e leitura de valores digitados", () => {
    assert.deepEqual(separarRotulo("Kit X · Pedido mínimo"), {
      objeto: "Kit X",
      atributo: "Pedido mínimo",
    });
    assert.equal(lerValorDigitado("preco", "R$ 1.299,90")?.valor, 1299.9);
    assert.equal(lerValorDigitado("pedido_minimo", "25 unidades")?.valor, 25);
    assert.equal(
      lerValorDigitado("prazo_entrega", "8 dias úteis")?.unidade,
      "dias_uteis",
    );
    assert.equal(lerValorDigitado("preco", "barato"), null);
    assert.equal(lerValorDigitado("observacao", "senha: abc123"), null);
  });
});
