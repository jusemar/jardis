// Núcleo compartilhado Home/Admin (2026-12-06): capacidades, intenções de conteúdo, elaboração sobre a
// resposta anterior, listagem, Markdown seguro com tabelas e fala de tabelas. Exemplos INÉDITOS (não são
// as frases do relatório do Codex nem do roteiro de diagnóstico), para não premiar regras por frase.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  type DisponibilidadeAgente,
  perguntaSobreCapacidade,
  textoDasCapacidades,
  topicosDaCapacidade,
} from "@/features/agentes/lib/capacidades-texto";
import {
  analisarIntencao,
  dependeDoHistorico,
  ehListagem,
  pedeAnalise,
  pedeConselhoOuOpiniao,
} from "@/features/conhecimento/lib/interpretar";
import { qualificadorSemRegistro } from "@/features/conhecimento/lib/recuperar";
import { TextoMarkdown } from "@/features/conversas/components/texto-markdown";
import {
  filtroDoTurno,
  negacaoDosRegistros,
} from "@/features/conversas/lib/higiene-resposta";
import {
  descreverContextoAtivo,
  montarBlocosDinamicos,
  montarPromptSistema,
} from "@/features/motores/lib/prompt-sistema";
import { limparParaFala } from "@/features/voz/lib/tratamento-texto";

const agentes = (
  pesquisa: DisponibilidadeAgente["situacao"],
): DisponibilidadeAgente[] => [
  {
    slug: "pesquisa-fornecedores",
    nome: "Pesquisa de Fornecedores",
    descricao: "Localiza fornecedores em páginas públicas.",
    situacao: pesquisa,
  },
  {
    slug: "analise-comercial",
    nome: "Análise Comercial",
    descricao: "Compara os resultados.",
    situacao: "colaboracao",
  },
];

describe("perguntas sobre capacidades", () => {
  test("reconhece perguntas sobre recursos do próprio Jardis", () => {
    for (const t of [
      "Jardis, você tem acesso à internet?",
      "Vc sabe buscar notícias de hoje?",
      "Quais ferramentas você possui?",
      "Quais são as suas limitações?",
      "Você é capaz de mandar e-mails?",
      "Você consegue lembrar das coisas que eu conto?",
      "Você consegue abrir uma planilha?",
      "Para que você serve?",
      "O que você sabe fazer?",
      "O que você ainda não consegue fazer?",
    ])
      assert.ok(perguntaSobreCapacidade(t), t);
  });

  test("não confunde perguntas de conhecimento ou pedidos de explicação", () => {
    for (const t of [
      "O que você sabe sobre os clientes da Netviu?",
      "Jardis, o que você sabe a respeito do meu treino?",
      "Você sabe quem inventou o telefone?",
      "Você pode me explicar como funciona a fotossíntese?",
      "Você consegue me ajudar a montar um cardápio?",
      "Quais fornecedores eu tenho?",
      "Pesquise fornecedores de baterias de moto.",
      "Você lembra o preço do pneu?",
      "Qual a diferença entre web e internet?",
    ])
      assert.ok(!perguntaSobreCapacidade(t), t);
  });

  test("tópicos: o que a pergunta tratou", () => {
    assert.deepEqual(topicosDaCapacidade("Você tem acesso à internet?"), [
      "pesquisa",
    ]);
    assert.ok(
      topicosDaCapacidade("Você é capaz de mandar e-mails?").includes("acoes"),
    );
    assert.deepEqual(topicosDaCapacidade("Para que você serve?"), ["geral"]);
    assert.ok(
      topicosDaCapacidade("Quais são as suas limitações?").includes("limites"),
    );
    // "páginas públicas" não é "publicar"; "compreender" não é "comprar".
    assert.ok(
      !topicosDaCapacidade("Você lê páginas públicas?").includes("acoes"),
    );
    assert.ok(
      !topicosDaCapacidade("Você consegue compreender áudio?").includes(
        "acoes",
      ),
    );
  });

  test("resposta reflete o estado real do agente (disponível, sem permissão, indisponível)", () => {
    const disp = textoDasCapacidades(
      ["pesquisa"],
      agentes("disponivel"),
      false,
    );
    assert.match(disp, /Pesquisa de Fornecedores/);
    assert.match(disp, /crie uma tarefa para pesquisar fornecedores de/);
    assert.match(disp, /respondo aqui na conversa, com as fontes/);
    assert.doesNotMatch(disp, /virá com os agentes/);
    const semPerm = textoDasCapacidades(
      ["pesquisa"],
      agentes("sem_permissao"),
      false,
    );
    assert.match(semPerm, /não tem permissão/);
    assert.doesNotMatch(semPerm, /crie uma tarefa/);
    assert.match(
      textoDasCapacidades(["pesquisa"], agentes("indisponivel"), false),
      /temporariamente indisponível/,
    );
  });

  test("ações externas aparecem como futuras e com aprovação; sem prometer o inexistente", () => {
    const t = textoDasCapacidades(["acoes"], agentes("disponivel"), false);
    assert.match(t, /ainda não estão habilitadas/);
    assert.match(t, /aprovação específica/);
    assert.doesNotMatch(t, /\b(já envio|já compro|enviei|comprei)\b/i);
  });

  test("por voz: curta e sem Markdown", () => {
    const t = textoDasCapacidades(
      ["agentes", "pesquisa"],
      agentes("disponivel"),
      true,
    );
    assert.doesNotMatch(t, /\*\*|\n- /);
    assert.ok(t.length < 700, String(t.length));
  });
});

describe("intenções: conteúdo, elaboração, listagem e opinião", () => {
  test("pedido de conteúdo ou ajuda não é execução nem registro", () => {
    for (const t of [
      "Faça uma lista de compras saudável para a semana.",
      "Escreva uma mensagem de aniversário para minha mãe.",
      "Crie um roteiro de viagem para Gramado.",
      "Me ajude a entender juros compostos.",
      "Redija um rascunho de proposta para um cliente novo.",
    ])
      // Conversa (conteúdo) ou planejamento ("roteiro de viagem"): nenhum dos dois age nem grava.
      assert.ok(
        ["conversa", "planejamento"].includes(analisarIntencao(t).principal),
        `${t} → ${analisarIntencao(t).principal}`,
      );
  });

  test("ações externas continuam sendo execução", () => {
    for (const t of [
      "Envie a proposta para o cliente.",
      "Crie a campanha de Natal da Vincis.",
      "Faça o pedido de 20 pneus.",
      "Compre 5 caixas de óleo.",
    ])
      assert.equal(analisarIntencao(t).principal, "execucao", t);
  });

  test("elaboração sobre a resposta anterior depende do histórico; assunto próprio não", () => {
    for (const t of [
      "Pode dar outro exemplo?",
      "Simplifique, por favor.",
      "Agora resuma em três linhas.",
      "Continue.",
    ])
      assert.ok(dependeDoHistorico(t), t);
    for (const t of [
      "Me dê um resumo sobre a Revolução Francesa e suas causas.",
      "Quais são os planetas do sistema solar?",
    ])
      assert.ok(!dependeDoHistorico(t), t);
  });

  test("listagem por imperativo", () => {
    assert.ok(ehListagem("Exiba os produtos cadastrados."));
    assert.ok(ehListagem("Me mostre os clientes."));
    assert.ok(!ehListagem("Por que a Lua tem fases?"));
  });

  test("opinião e conselho não são consulta a registros", () => {
    assert.ok(pedeConselhoOuOpiniao("O que acha de abrir uma loja de bolos?"));
    assert.ok(pedeConselhoOuOpiniao("Como posso vender mais pela internet?"));
    assert.ok(!pedeConselhoOuOpiniao("Qual o preço do óleo 20W50?"));
  });
});

describe("Markdown seguro no renderizador compartilhado", () => {
  const html = (texto: string) =>
    renderToStaticMarkup(createElement(TextoMarkdown, { texto }));

  test("tabela GFM vira <table> com rolagem horizontal", () => {
    const h = html(
      "| Item | Preço |\n| :--- | ---: |\n| **Óleo** | R$ 30 |\n| Filtro | R$ 15 |",
    );
    assert.match(h, /<div class="[^"]*overflow-x-auto[^"]*"><table/);
    assert.match(h, /<th[^>]*>Item<\/th>/);
    assert.match(h, /<strong[^>]*>Óleo<\/strong>/);
    assert.equal((h.match(/<tr>/g) ?? []).length, 3);
  });

  test("tabela incompleta (streaming) aparece como texto, sem quebrar", () => {
    const h = html("Comparação:\n\n| Item | Preço |\n| :--");
    assert.doesNotMatch(h, /<table/);
    assert.match(h, /Item/);
  });

  test("listas, cabeçalhos, código, links http e conteúdo longo", () => {
    const h = html(
      `## Título\n\n- um\n- dois\n\n1. a\n2. b\n\n\`\`\`ts\nconst x = 1;\n\`\`\`\n\n[site](https://exemplo.invalid)\n\n${"palavra ".repeat(800)}`,
    );
    assert.match(h, /<ul/);
    assert.match(h, /<ol/);
    assert.match(h, /<pre/);
    assert.match(
      h,
      /href="https:\/\/exemplo.invalid"[^>]*rel="noopener noreferrer nofollow"/,
    );
  });

  test("bloqueia HTML, scripts, imagens, caixas de seleção e links perigosos", () => {
    const h = html(
      `<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n![x](https://exemplo.invalid/a.png)\n\n- [x] feito\n\n[clique](javascript:alert(1))\n\n| a |\n| - |\n| <b onclick="x()">b</b> |`,
    );
    assert.doesNotMatch(h, /<script|onerror|onclick|<img|<input|javascript:/i);
  });
});

describe("fala de tabelas", () => {
  test("linha separadora não é falada; células viram pausas", () => {
    const f = limparParaFala(
      "| Plano | Valor |\n| :--- | ---: |\n| Básico | R$ 10 |",
    );
    assert.doesNotMatch(f, /[|]|-{3}|:-/);
    assert.match(f, /Plano, Valor/);
    assert.match(f, /Básico, R\$ 10/);
  });

  test("texto comum preserva hífens e pontuação", () => {
    assert.equal(
      limparParaFala("Bem-vindo - tudo certo."),
      "Bem-vindo - tudo certo.",
    );
  });
});

describe("consulta por tipo com qualificador específico", () => {
  const ctx = [{ id: "1", slug: "nooo", nome: "Nooo" }];
  const forn = ["fornecedor", "distribuidor", "distribuidora"];
  test("qualificador que não é empresa bloqueia a listagem geral", () => {
    assert.ok(
      qualificadorSemRegistro(
        "Quem é o fornecedor de parafusos da Nooo?",
        forn,
        ctx,
      ),
    );
    assert.ok(
      qualificadorSemRegistro("Tenho distribuidores de tinta?", forn, ctx),
    );
  });
  test("sem qualificador ou com empresa: listagem permitida", () => {
    assert.ok(!qualificadorSemRegistro("Mostre meus fornecedores.", forn, ctx));
    assert.ok(
      !qualificadorSemRegistro("Quais fornecedores da Nooo?", forn, ctx),
    );
  });
});

describe("coerência com os registros recuperados (qualquer tipo)", () => {
  test("negação global de um tipo presente é descartada; lacuna específica é mantida", () => {
    const casos: Array<[string[], string, boolean]> = [
      [["cliente"], "Não há clientes registrados no sistema.", true],
      [["cliente"], "Nenhum cliente foi encontrado.", true],
      [["servico"], "Não existem serviços cadastrados.", true],
      [["produto"], "Não encontrei produtos registrados.", true],
      [["pessoa"], "Não há registros sobre pessoas.", true],
      [["conhecimento"], "Não tenho informações registradas.", true],
      [["cliente"], "Não há registro do telefone desse cliente.", false],
      [
        ["produto"],
        "Não encontrei informação sobre o prazo de entrega.",
        false,
      ],
      [["fornecedor"], "Não há clientes registrados.", false], // tipo não recuperado: pode ser verdade
      [["cliente"], "A Clínica Sol é sua cliente desde março.", false],
    ];
    for (const [tipos, frase, descarta] of casos)
      assert.equal(
        negacaoDosRegistros(tipos)!.test(frase),
        descarta,
        `${tipos} | ${frase}`,
      );
    assert.equal(negacaoDosRegistros([]), null);
  });

  test("filtro do turno retira só a frase contraditória do fluxo do modelo", () => {
    let saida = "";
    const f = filtroDoTurno((d) => (saida += d), {
      filtrarPorFrase: false,
      descartar: [negacaoDosRegistros(["fornecedor"])!],
    });
    for (const pedaco of [
      "Recomendo priorizar a Alfa, que tem o menor prazo. ",
      "Não há fornecedores reg",
      "istrados no sistema. Vale confirmar o frete.",
    ])
      f.adicionar(pedaco);
    f.concluir();
    assert.equal(
      saida,
      "Recomendo priorizar a Alfa, que tem o menor prazo. Vale confirmar o frete.",
    );
  });

  test("análise × listagem pura", () => {
    for (const t of [
      "Quais clientes temos e qual é o mais antigo?",
      "Liste os serviços e compare os valores.",
      "Quais produtos vale a pena destacar?",
    ])
      assert.ok(pedeAnalise(t), t);
    for (const t of [
      "Liste meus serviços.",
      "Quais são os contatos da Netviu?",
    ])
      assert.ok(!pedeAnalise(t), t);
  });
});

describe("empresa do contexto fora do prompt fixo", () => {
  test("modo contexto: prompt fixo sem a empresa; descrição só no bloco dinâmico", () => {
    const c = {
      slug: "loja-teste",
      nome: "Loja Teste Fictícia",
      tipo: "empresa" as const,
      ficticio: true,
    };
    const sistema = montarPromptSistema(
      { modo: "contexto", contexto: c },
      false,
    );
    assert.doesNotMatch(sistema, /Loja Teste Fictícia/);
    assert.match(descreverContextoAtivo(c), /empresa Loja Teste Fictícia/);
    const casual = montarBlocosDinamicos({
      conhecimento: "",
      precisaDeDados: false,
      ecossistema: descreverContextoAtivo(c),
    });
    assert.doesNotMatch(casual, /Loja Teste/);
    const negocio = montarBlocosDinamicos({
      conhecimento: "",
      precisaDeDados: true,
      empresarial: true,
      ecossistema: descreverContextoAtivo(c),
    });
    assert.match(negocio, /Loja Teste Fictícia/);
  });
});
