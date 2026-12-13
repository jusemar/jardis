// Regras puras do conhecimento (Etapa 11): texto PT-BR, ancoragem contra alucinação, interpretação
// transversal, credenciais e formato das notas do Obsidian. Dados fictícios.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  analisarIntencao,
  classificarCerteza,
  contextosMencionados,
  ehContinuacao,
  ehPergunta,
  ehPerguntaDireta,
  interpretarSolicitacao,
  pedeExplicacaoGeral,
  perguntaDeResponsabilidade,
  perguntaSobreFatoDaEmpresa,
  perguntaSobreFatoDoProprietario,
  semMolduraDePedido,
  temSinaisDeConhecimento,
} from "@/features/conhecimento/lib/interpretar";
import { contemCredencial } from "@/features/conhecimento/lib/segredos";
import {
  chaveEntidade,
  cobreAPergunta,
  nomeAncorado,
  numerosNoTexto,
  radical,
  termosDeBusca,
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
import {
  filtroDeAlegacoes,
  filtroDeAlegacoesPorFrase,
  FRASE_SOBRE_RESPONSAVEL,
  frasesDeResponsabilidade,
  historicoParaModelo,
  semConfirmacoesDeRegistro,
} from "@/features/conversas/lib/higiene-resposta";
import {
  montarBlocosDinamicos,
  montarPromptSistema,
} from "@/features/motores/lib/prompt-sistema";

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

describe("intenção da mensagem (determinística)", () => {
  const casos: Array<[string, string, string]> = [
    // [mensagem, intenção principal, texto que pode virar conhecimento]
    [
      "Jardis, qual é o preço atual do kit de transmissão da Distribuidora Horizonte na Nooo e qual empresa do meu ecossistema seria responsável por criar uma campanha de marketing para esse produto?",
      "consulta",
      "",
    ],
    ["Quem cuida do marketing da Nooo?", "consulta", ""],
    ["Verifique se a Horizonte tem estoque do kit.", "consulta", ""],
    ["Compare os fornecedores do kit", "consulta", ""],
    [
      "A Horizonte fornece kits por R$ 85, com pedido mínimo de 20 unidades.",
      "registro",
      "A Horizonte fornece kits por R$ 85, com pedido mínimo de 20 unidades.",
    ],
    [
      "Registre que o telefone da Horizonte é (00) 4000-1234.",
      "registro",
      "Registre que o telefone da Horizonte é (00) 4000-1234.",
    ],
    [
      "A Horizonte aumentou o preço do kit de R$ 85 para R$ 92. O prazo agora é de cinco dias úteis.",
      "atualizacao",
      "A Horizonte aumentou o preço do kit de R$ 85 para R$ 92. O prazo agora é de cinco dias úteis.",
    ],
    [
      "Atualize o preço do kit da Horizonte para R$ 99.",
      "atualizacao",
      "Atualize o preço do kit da Horizonte para R$ 99.",
    ],
    [
      "Na verdade o pedido mínimo da Horizonte é de 30 unidades.",
      "correcao",
      "Na verdade o pedido mínimo da Horizonte é de 30 unidades.",
    ],
    ["Monte um plano para negociar o kit abaixo de R$ 85.", "planejamento", ""],
    ["Como devo organizar as compras da Nooo este mês?", "planejamento", ""],
    ["Negocie com a Horizonte o kit por R$ 80.", "execucao", ""],
    ["Peça uma cotação de 50 kits à Horizonte.", "execucao", ""],
    ["Você pode pedir à Netviu uma campanha para o kit?", "execucao", ""],
    [
      "Pode comprar 20 kits da Horizonte por R$ 92, está autorizado.",
      "autorizacao",
      "",
    ],
    [
      "Acho que a Horizonte talvez dê desconto de 10% no kit.",
      "hipotetica",
      "",
    ],
    ["Qual seria o preço se a Horizonte aumentar 10%?", "hipotetica", ""],
    ["E se a Horizonte cobrar R$ 100 pelo kit?", "hipotetica", ""],
    [
      "A Horizonte baixou o preço do kit para R$ 88. Qual fornecedor está mais barato?",
      "consulta",
      "A Horizonte baixou o preço do kit para R$ 88.",
    ],
    ["Obrigado, Jardis!", "conversa", ""],
  ];
  for (const [texto, intencao, aprendivel] of casos)
    test(`${intencao}: ${texto.slice(0, 60)}`, () => {
      const a = analisarIntencao(texto);
      assert.equal(a.principal, intencao);
      assert.equal(a.textoAprendivel, aprendivel);
    });
  test("registro puro não precisa de resposta do modelo; mista precisa", () => {
    assert.equal(
      analisarIntencao("A Horizonte vende o kit por R$ 85.").precisaResposta,
      false,
    );
    assert.equal(
      analisarIntencao("A Horizonte vende o kit por R$ 85. Está bom?")
        .precisaResposta,
      true,
    );
  });
});

describe("higiene do que o modelo vê e diz", () => {
  test("histórico sem confirmações de registro nem listagens (o modelo não imita 'Atualizei')", () => {
    const h = historicoParaModelo([
      { papel: "usuario", conteudo: "A Horizonte vende o kit por R$ 85." },
      {
        papel: "assistente",
        conteudo:
          "Registrei na Nooo: Distribuidora Horizonte, Kit — preço R$ 85,00. Coloquei na Nooo por ser a empresa de compras; se for de outra empresa, é só dizer.",
      },
      { papel: "usuario", conteudo: "Qual o preço do kit?" },
      {
        papel: "assistente",
        conteudo:
          "Atualizei na **Nooo**: Fornecedor Horizonte — preço R$ 98,00. O prazo de entrega é de 5 dias úteis.",
      },
      {
        papel: "assistente",
        conteudo:
          "Pelos registros do Jardis:\n• [Nooo] Produto: Kit\n  - preço R$ 98,00\n\nO kit da Horizonte é o mais barato.",
      },
    ]);
    assert.deepEqual(
      h.map((m) => m.conteudo),
      [
        "A Horizonte vende o kit por R$ 85.",
        "Qual o preço do kit?",
        "O prazo de entrega é de 5 dias úteis.",
        "O kit da Horizonte é o mais barato.",
      ],
    );
    assert.equal(
      semConfirmacoesDeRegistro("O kit custa R$ 98,00."),
      "O kit custa R$ 98,00.",
    );
  });

  test("saída do modelo: primeira frase alegando ação é descartada; o resto passa", () => {
    const rodar = (pedacos: string[]) => {
      let saida = "";
      const f = filtroDeAlegacoes((d) => (saida += d));
      for (const p of pedacos) f.adicionar(p);
      f.concluir();
      return saida;
    };
    assert.equal(
      rodar([
        "Atualizei na **Nooo**: preço R$ 98,00.",
        " O kit custa R$ 98,00.",
      ]),
      "O kit custa R$ 98,00.",
    );
    assert.equal(
      rodar(["O kit custa ", "R$ 98,00. A Netviu ", "cuida do marketing."]),
      "O kit custa R$ 98,00. A Netviu cuida do marketing.",
    );
    assert.equal(rodar(["Certo"]), "Certo");
  });

  test("pedido de ação misturado: qualquer frase com alegação de ação é descartada", () => {
    let saida = "";
    const f = filtroDeAlegacoesPorFrase((d) => (saida += d));
    for (const p of [
      "O pedido de negociação foi registrado no Jardis: solicitei um desconto. ",
      "O kit custa R$ 92,00 hoje.",
      " A Nooo cuida das compras.",
    ])
      f.adicionar(p);
    f.concluir();
    assert.equal(saida, "O kit custa R$ 92,00 hoje. A Nooo cuida das compras.");
  });

  test("consulta: o modelo é avisado de que nada foi registrado, solicitado ou executado", () => {
    const bloco = montarBlocosDinamicos({
      conhecimento: "• [Nooo] Fornecedor: Horizonte",
      precisaDeDados: true,
      intencao: "consulta",
      interpretacao: "A Netviu é a empresa responsável por marketing da Nooo.",
    });
    assert.match(bloco, /CONSULTA/);
    assert.match(
      bloco,
      /Nada foi registrado, alterado, solicitado ou executado/,
    );
    assert.match(bloco, /não é um pedido/);
  });
});

describe("responsável por área: fato do ecossistema dito pelo código", () => {
  const frase = (t: string) =>
    frasesDeResponsabilidade(t, interpretarSolicitacao(t, CONTEXTOS));
  test("pergunta sobre responsável → frase determinística correta", () => {
    assert.equal(
      frase(
        "Qual o preço do kit da Horizonte na Nooo e qual empresa seria responsável por criar uma campanha de marketing para ele?",
      ),
      "A Netviu é a responsável pelo marketing da Nooo.",
    );
    assert.equal(
      frase("Quem cuida da contabilidade?"),
      "A Vincis é a responsável pela contabilidade.",
    );
  });
  test("frases do modelo sobre responsável são descartadas quando o código as diz", () => {
    let saida = "";
    const f = filtroDeAlegacoesPorFrase(
      (d) => (saida += d),
      FRASE_SOBRE_RESPONSAVEL,
    );
    f.adicionar(
      "O kit custa R$ 92,00. A empresa responsável por criar a campanha seria a Vincis. ",
    );
    f.concluir();
    assert.equal(saida, "O kit custa R$ 92,00. ");
  });
  test("pergunta que não é sobre responsável → nada acrescentado", () => {
    assert.equal(frase("Qual o preço do kit na Horizonte?"), null);
  });
});

describe("contexto seletivo e histórico comercial (correções finais)", async () => {
  const { dependeDoHistorico } =
    await import("@/features/conhecimento/lib/interpretar");
  const { selecionarHistorico } =
    await import("@/features/conversas/lib/higiene-resposta");
  const { pedeHistoricoComercial, atributosCitados, textoDoHistorico } =
    await import("@/features/conhecimento/lib/historico");

  test("pergunta autônoma não depende do histórico; referência e pergunta curta dependem", () => {
    for (const t of [
      "Jardis, qual é o preço atual do kit de transmissão da Distribuidora Horizonte?",
      "Qual o prazo de entrega da Papelaria Aurora para a Vincis?",
      "Me dê três ideias de post para o Instagram da Netviu.",
      "Bom dia, Jardis",
    ])
      assert.equal(dependeDoHistorico(t), false, t);
    for (const t of [
      "E o prazo?",
      "Explique melhor isso.",
      "Como eu disse antes, compare os dois.",
      "E a Vincis?",
      "Repita a segunda opção.",
    ])
      assert.equal(dependeDoHistorico(t), true, t);
  });

  test("histórico seletivo: só a mensagem atual quando autônoma; anteriores limpas quando depende", () => {
    const msgs = [
      { papel: "usuario" as const, conteudo: "Preço e quem faz a campanha?" },
      {
        papel: "assistente" as const,
        conteudo: "R$ 98. A Netviu é a responsável pelo marketing da Nooo.",
      },
      { papel: "usuario" as const, conteudo: "Qual o preço atual do kit?" },
    ];
    assert.deepEqual(selecionarHistorico(msgs, false), [msgs[2]]);
    assert.equal(selecionarHistorico(msgs, true).length, 3);
  });

  test("pedido de histórico comercial e atributos citados", () => {
    assert.ok(
      pedeHistoricoComercial(
        "Quais foram os preços anteriores do óleo da Lubrificantes Sol?",
      ),
    );
    assert.ok(
      pedeHistoricoComercial("Como o prazo da Papelaria Aurora mudou?"),
    );
    assert.ok(!pedeHistoricoComercial("Qual é o preço atual do kit?"));
    assert.deepEqual(atributosCitados("preços anteriores e prazo"), [
      "preco",
      "prazo_entrega",
      "valor",
    ]);
  });

  test("texto do histórico: todas as versões, atual destacada, anteriores substituídas", () => {
    const d = (s: string) => new Date(`${s}T12:00:00-03:00`);
    const texto = textoDoHistorico(
      [
        {
          contexto: "Nooo",
          fornecedor: "Lubrificantes Sol",
          objeto: "Óleo 20W50",
          atributo: "preco",
          rotulo: "Preço",
          versoes: [
            {
              id: "1",
              valor: "R$ 30,00",
              registradoEm: d("2026-11-01"),
              encerradoEm: d("2026-11-10"),
              origem: "conversa",
            },
            {
              id: "2",
              valor: "R$ 32,00",
              registradoEm: d("2026-11-10"),
              encerradoEm: d("2026-11-20"),
              origem: "obsidian",
            },
            {
              id: "3",
              valor: "R$ 31,00",
              registradoEm: d("2026-11-20"),
              encerradoEm: null,
              origem: "conversa",
            },
          ],
        },
      ],
      false,
    )!;
    assert.match(
      texto,
      /R\$ 30,00 — registrado em 01\/11\/2026, pela conversa; substituído em 10\/11\/2026/,
    );
    assert.match(
      texto,
      /R\$ 32,00 — registrado em 10\/11\/2026, correção no Obsidian/,
    );
    assert.match(texto, /\*\*R\$ 31,00 — atual\*\*/);
    assert.match(texto, /não são condições disponíveis hoje/);
    const voz = textoDoHistorico(
      [
        {
          contexto: "Nooo",
          fornecedor: "Lubrificantes Sol",
          objeto: "Óleo 20W50",
          atributo: "preco",
          rotulo: "Preço",
          versoes: [
            {
              id: "1",
              valor: "R$ 30,00",
              registradoEm: d("2026-11-01"),
              encerradoEm: d("2026-11-10"),
              origem: "conversa",
            },
            {
              id: "3",
              valor: "R$ 31,00",
              registradoEm: d("2026-11-20"),
              encerradoEm: null,
              origem: "conversa",
            },
          ],
        },
      ],
      true,
    )!;
    assert.equal(
      voz,
      "Preço de Óleo 20W50 na Lubrificantes Sol: antes R$ 30,00; atual R$ 31,00.",
    );
  });
});

describe("aprendizado generalizado: intenção e papéis (Etapa 11, correção final)", async () => {
  const { analisarIntencao } =
    await import("@/features/conhecimento/lib/interpretar");
  const intencoes = (t: string) =>
    analisarIntencao(t).frases.map((f) => f.intencao);

  test("orientação duradoura × instrução da tarefa atual", () => {
    assert.deepEqual(
      intencoes(
        "Quando eu perguntar somente o preço de um produto, responda apenas o preço.",
      ),
      ["orientacao"],
    );
    assert.deepEqual(
      intencoes(
        "Na Vincis, os documentos dos clientes devem ser conferidos antes do fechamento mensal.",
      ),
      ["orientacao"],
    );
    assert.deepEqual(intencoes("Não faça essa associação novamente."), [
      "orientacao",
    ]);
    assert.deepEqual(intencoes("Responda em tópicos."), ["conversa"]);
  });

  test("correções em linguagem natural", () => {
    for (const t of [
      "Você registrou na empresa errada.",
      "Essa informação pertence à Vincis.",
      "Não é uma despesa, é uma receita.",
      "Esse valor está incorreto.",
      "O vencimento correto é dia 20.",
      "Essa informação não é mais válida.",
    ])
      assert.deepEqual(intencoes(t), ["correcao"], t);
  });

  test("afirmações sobre as empresas viram registro; conversa solta não", () => {
    assert.deepEqual(
      intencoes(
        "A reunião de planejamento da Netviu acontece toda segunda-feira às 9h.",
      ),
      ["registro"],
    );
    assert.deepEqual(
      intencoes(
        "A Vincis cobra R$ 350,00 mensais pela contabilidade. O vencimento é todo dia 15.",
      ),
      ["registro", "registro"],
    );
    assert.deepEqual(intencoes("Hoje estou cansado."), ["conversa"]);
    assert.deepEqual(intencoes("Planeje uma campanha para a Nooo."), [
      "planejamento",
    ]);
  });
});

describe("botão de copiar: texto integral sem marcas de formatação", async () => {
  const { textoParaCopiar } =
    await import("@/features/conversas/lib/texto-para-copiar");
  test("preserva parágrafos, listas, valores e quebras de linha", () => {
    const md =
      "Preço — Kit (Nooo):\n  - R$ 85,00 — registrado em 03/12/2026\n  - **R$ 95,00 — atual**\n\n\n\nVeja [a nota](Empresas/Nooo.md) e `código`.";
    assert.equal(
      textoParaCopiar(md),
      "Preço — Kit (Nooo):\n  - R$ 85,00 — registrado em 03/12/2026\n  - R$ 95,00 — atual\n\nVeja a nota (Empresas/Nooo.md) e código.",
    );
  });
});

describe("declarações duráveis por critérios gerais (sem lista de verbos ou assuntos)", async () => {
  const { analisarIntencao, ehSobreOProprietario } =
    await import("@/features/conhecimento/lib/interpretar");
  const { contextosAlvo } =
    await import("@/features/conhecimento/lib/recuperar");
  const i = (t: string) => analisarIntencao(t).frases.map((f) => f.intencao);
  test("afirmações sobre empresas, o proprietário e assuntos viram registro", () => {
    for (const t of [
      "Jardis, todas as sextas-feiras, a Vincis realiza uma reunião interna para avaliar as pendências da semana.",
      "Jardis, todas as quartas-feiras eu estudo inteligência artificial durante uma hora no período da noite.",
      "Minha filha faz natação às terças e quintas.",
      "Eu moro em Curitiba desde 2019 com minha família.",
      "Aprendi que índices compostos aceleram consultas com filtros múltiplos.",
      "O escritório da Netviu fecha às 18h nas sextas.",
    ])
      assert.deepEqual(i(t), ["registro"], t);
  });
  test("obrigação ('deve ser + particípio') é regra; probabilidade e dúvida não", () => {
    assert.deepEqual(
      i(
        "Na Nooo, toda nota fiscal de compra deve ser conferida com o pedido antes do pagamento.",
      ),
      ["orientacao"],
    );
    assert.deepEqual(i("O frete deve ser caro nessa época."), ["hipotetica"]);
    assert.deepEqual(i("Acho que o pedido deve ser enviado amanhã."), [
      "hipotetica",
    ]);
  });
  test("estado passageiro, vontade e conversa social não viram registro", () => {
    for (const t of [
      "Hoje estou cansado.",
      "Vou almoçar agora.",
      "Eu gostaria de entender melhor o mercado de motos.",
      "Obrigado, Jardis, foi muito útil essa resposta.",
    ])
      assert.deepEqual(i(t), ["conversa"], t);
  });
  test("pergunta em primeira pessoa também pesquisa o contexto pessoal", () => {
    const ctxs = [
      { id: "1", slug: "pessoal", nome: "Pessoal" },
      { id: "2", slug: "nooo", nome: "Nooo" },
    ];
    assert.ok(
      ehSobreOProprietario("Quando eu estudo inteligência artificial?"),
    );
    assert.deepEqual(
      contextosAlvo("Quando eu estudo inteligência artificial?", ctxs).map(
        (c) => c.slug,
      ),
      ["pessoal", "nooo"],
    );
    // Sem empresa citada, todos os autorizados (o português omite o sujeito: "Tenho algum hábito…?").
    assert.deepEqual(
      contextosAlvo("Tenho algum hábito na quarta?", ctxs).map((c) => c.slug),
      ["pessoal", "nooo"],
    );
    assert.deepEqual(
      contextosAlvo("Qual o preço do kit da Nooo?", ctxs).map((c) => c.slug),
      ["nooo"],
    );
  });
});

describe("recuperação e conversa de propósito geral (teste 13 e 17)", () => {
  test("termos de busca incluem as partes das palavras compostas (singular, plural e forma curta)", () => {
    const pergunta = termosDeBusca("O que eu faço na quarta-feira?");
    const nota = termosDeBusca("Todas as quartas-feiras eu estudo.");
    for (const t of ["quarta", "feira"]) {
      assert.ok(pergunta.includes(t), t);
      assert.ok(nota.includes(t), t);
    }
    // As chaves de identidade não mudam (tokenizar segue sem as partes).
    assert.deepEqual(tokenizar("quartas-feiras"), ["quartas-feira"]);
  });

  test("texto livre: dois termos em comum OU metade dos termos da pergunta", () => {
    assert.ok(cobreAPergunta(1, 2)); // "o que eu faço às quartas?"
    assert.ok(cobreAPergunta(2, 9));
    assert.ok(!cobreAPergunta(1, 4)); // "dica para organizar a semana"
    assert.ok(!cobreAPergunta(0, 1));
  });

  test("regras de negócio só em mensagem empresarial; conversa geral é livre e honesta", () => {
    const sistema = montarPromptSistema(
      {
        modo: "geral",
        contextos: CONTEXTOS.map((c) => ({
          ...c,
          tipo:
            c.slug === "pessoal" ? ("pessoal" as const) : ("empresa" as const),
          ficticio: true,
        })),
      },
      false,
    );
    assert.doesNotMatch(sistema, /Prazo de entrega|sem citar as empresas/);
    // A lista das empresas só entra em mensagem empresarial (não no prompt fixo).
    assert.doesNotMatch(sistema, /Nooo —|Netviu —/);
    assert.match(sistema, /propósito geral/);
    const geral = montarBlocosDinamicos({
      conhecimento: "",
      precisaDeDados: false,
      intencao: "conversa",
    });
    assert.doesNotMatch(geral, /Prazo de entrega|CONTRATADOS/);
    const negocio = montarBlocosDinamicos({
      conhecimento: "Fornecedor: Distribuidora Horizonte",
      precisaDeDados: true,
      intencao: "consulta",
      empresarial: true,
    });
    assert.match(negocio, /Prazo de entrega/);
    const semRegistro = montarBlocosDinamicos({
      conhecimento: "",
      precisaDeDados: false,
      intencao: "consulta",
    });
    assert.match(semRegistro, /não significa que não exista/);
  });
});

describe("pergunta sobre fato do proprietário × pedido de conselho (critério gramatical)", () => {
  test("fatos dele: rotina, hábitos e dados pessoais", () => {
    for (const f of [
      "Que esporte eu pratico às quintas-feiras?",
      "Qual é o meu horário de academia?",
      "Jardis, onde eu guardo os documentos do carro?",
      "Com quem eu almoço às terças?",
    ])
      assert.ok(perguntaSobreFatoDoProprietario(f), f);
  });
  test("conselho, explicação, opinião, afirmação ou pergunta sobre empresa não são fatos dele", () => {
    for (const f of [
      "Como eu faço para melhorar minha concentração nos estudos?",
      "O que eu devo estudar primeiro?",
      "Qual o melhor curso para mim?",
      "O que você acha da minha ideia?",
      "Eu gostaria de aprender inglês.",
      "Que dia é a reunião de diretoria da Jaaa?",
    ])
      assert.ok(!perguntaSobreFatoDoProprietario(f), f);
  });
});

describe("moldura do pedido não é o assunto (voz, 2026-12-12)", () => {
  test("o 'eu' de quem pede não torna a pergunta um fato do proprietário", () => {
    for (const f of [
      "Eu quero que você me diga o nome de Distribuidores de Informática que tem em Bel Horizonte",
      "Eu gostaria de saber quais são os planetas do sistema solar?",
      "Eu quero que você me informe como eu faço um bolo",
    ])
      assert.ok(!perguntaSobreFatoDoProprietario(f), f);
  });
  test("só a moldura sai; vontade comum não é moldura", () => {
    assert.equal(
      semMolduraDePedido("Eu quero que você me dê o nome de rios"),
      "o nome de rios",
    );
    for (const f of [
      "Eu gostaria de entender melhor o mercado de motos.",
      "Eu quero desse modelo azul",
    ])
      assert.equal(semMolduraDePedido(f), f);
  });
  test("pronome, posse, cadastro ou memória no assunto continuam protegidos", () => {
    for (const f of [
      "Eu quero que você me diga qual é o meu horário de academia",
      "Eu quero que você me diga que esporte eu pratico às quintas",
      "Eu quero que você me diga o que sabe sobre mim",
      "Eu quero que você me diga o telefone do fornecedor cadastrado no Jardis",
      "Quero que você me diga o que está registrado sobre a reunião",
      "Eu quero que você me mostre o que tem na memória sobre a viagem",
    ])
      assert.ok(perguntaSobreFatoDoProprietario(f), f);
  });
});

describe("pergunta sobre fato de empresa citada (correção residual da Etapa 11)", () => {
  test("fato específico de empresa citada → proteção determinística quando não há registro", () => {
    for (const f of [
      "Que dia é a reunião de diretoria da Jaaa?",
      "Qual é o prazo de pagamento da Vincis para a Papelaria Aurora?",
      "Quem é o fornecedor de embalagens da Nooo?",
      "Quando a Netviu entregou o último relatório?",
    ])
      assert.ok(perguntaSobreFatoDaEmpresa(f, CONTEXTOS), f);
  });
  test("sobre a empresa em si, conselho, opinião, explicação ou sem empresa: fica com o modelo", () => {
    for (const f of [
      "O que a Netviu faz?",
      "Como a Nooo pode melhorar as vendas?",
      "Que ideias de campanha você sugere para a Vincis?",
      "Qual seria a melhor estratégia para a Nooo?",
      "Que dia é a reunião de diretoria?",
      "A Vincis realiza reuniões às sextas.",
    ])
      assert.ok(!perguntaSobreFatoDaEmpresa(f, CONTEXTOS), f);
  });
  test("pergunta de responsabilidade (interpretação do ecossistema) × fato específico com domínio", () => {
    for (const f of [
      "Quem cuida do marketing da Nooo?",
      "Qual empresa trata das compras?",
    ])
      assert.ok(perguntaDeResponsabilidade(f), f);
    // E2E da Etapa 12.1: o domínio citado (atendimento, fornecedores) bloqueava o "sem registro".
    for (const f of [
      "Qual é o horário de atendimento da Vincis?",
      "Qual o prazo de entrega do fornecedor de embalagens da Nooo?",
    ]) {
      assert.ok(!perguntaDeResponsabilidade(f), f);
      assert.ok(perguntaSobreFatoDaEmpresa(f, CONTEXTOS), f);
    }
  });
});

describe("explicação geral não é consulta a registros (2026-12-11)", () => {
  test("pergunta conceitual com palavras de domínio é conhecimento geral", () => {
    for (const f of [
      "Qual é a diferença entre um distribuidor, um atacadista e um fabricante?",
      "Explique as vantagens comerciais de comprar de cada um deles.",
      "O que é um representante comercial?",
      "Como funciona a compra no atacado?",
      "Jardis, quais são as vantagens de comprar direto do fabricante?",
    ])
      assert.equal(pedeExplicacaoGeral(f), true, f);
  });
  test("pergunta que aponta para registros, empresas ou valores continua protegida", () => {
    for (const f of [
      "Qual é a diferença de preço entre os fornecedores?",
      "Quais são os meus fornecedores de embalagens?",
      "Explique os fornecedores cadastrados.",
      "O que é que a Nooo compra da Distribuidora Fictícia?",
      "Qual a diferença entre os nossos distribuidores?",
      "Quais distribuidores temos em Contagem?",
      "Qual o prazo de entrega do fornecedor?",
    ])
      assert.equal(pedeExplicacaoGeral(f), false, f);
  });
});
