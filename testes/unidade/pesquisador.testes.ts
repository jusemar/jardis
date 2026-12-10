// Formação profissional do agente 01 — Pesquisa de Fornecedores (ficha 1.0.0): competências puras.
// Dados fictícios; nenhuma rede, nenhum banco.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  categorizarFonte,
  classificarTipo,
  consultaPara,
  enderecos,
  escolherNome,
  limparNome,
  nomeDeFicha,
  nucleoDoNome,
  verificarLocal,
  whatsapps,
} from "@/features/agentes/lib/sourcing/classificacao";
import { resumoDaPesquisa } from "@/features/agentes/lib/sourcing/entrega";
import {
  compatibilidade,
  descreverPedido,
  interpretarPedido,
} from "@/features/agentes/lib/sourcing/interpretacao";
import {
  avaliarPagina,
  consolidar,
} from "@/features/agentes/lib/sourcing/qualificacao";
import type { ResultadoPesquisa } from "@/features/agentes/lib/sourcing/tipos";

describe("interpretação natural do pedido (sem regras por segmento)", () => {
  test("a frase da validação reprovada: tipo, produto e cidades; empresa fora do produto", () => {
    const i = interpretarPedido(
      "Jardis, pesquise distribuidores de motopeças em Belo Horizonte e Contagem para a empresa Nooo.",
    )!;
    assert.equal(i.produto, "motopeças");
    assert.equal(i.tipo, "distribuidor");
    assert.deepEqual(
      i.localizacoes.map((l) => l.nome),
      ["Belo Horizonte", "Contagem"],
    );
    assert.equal(i.analise, false);
  });
  test("cinco segmentos em linguagem natural", () => {
    const casos: [string, string, string, string[]][] = [
      [
        "Pesquise distribuidores de motopeças em BH e Contagem.",
        "motopeças",
        "distribuidor",
        ["Belo Horizonte", "Contagem"],
      ],
      ["Encontre fornecedores de embalagens.", "embalagens", "fornecedor", []],
      ["Preciso de fabricantes de capacetes.", "capacetes", "fabricante", []],
      ["Quem vende colchões no atacado?", "colchões", "atacadista", []],
      [
        "Encontre fornecedores de material hospitalar.",
        "material hospitalar",
        "fornecedor",
        [],
      ],
      [
        "pesquise distribuidores de equipamentos de informática em curitiba - pr",
        "equipamentos de informática",
        "distribuidor",
        ["Curitiba"],
      ],
    ];
    for (const [frase, produto, tipo, cidades] of casos) {
      const i = interpretarPedido(frase);
      assert.ok(i, frase);
      assert.equal(i!.produto, produto, frase);
      assert.equal(i!.tipo, tipo, frase);
      assert.deepEqual(
        i!.localizacoes.map((l) => l.nome),
        cidades,
        frase,
      );
    }
  });
  test("premissas declaradas quando algo não foi dito; abreviação explicada", () => {
    const i = interpretarPedido("Encontre fornecedores de embalagens.")!;
    assert.ok(
      i.premissas.some((p) => /Tipo de fornecedor não especificado/.test(p)),
    );
    assert.ok(i.premissas.some((p) => /Localização não informada/.test(p)));
    const bh = interpretarPedido("Pesquise distribuidores de motopeças em BH")!;
    assert.ok(
      bh.premissas.some((p) =>
        /“BH” entendido como Belo Horizonte \(MG\)/.test(p),
      ),
    );
    assert.equal(bh.localizacoes[0]!.uf, "MG");
  });
  test("análise comercial só quando pedida; restrições; prestador; varejo; estado", () => {
    const comp = interpretarPedido(
      "Pesquise fornecedores de papel A4 e compare os preços",
    )!;
    assert.equal(comp.analise, true);
    assert.equal(
      comp.produto,
      "papel A4",
      "a ação seguinte não entra no produto",
    );
    assert.equal(
      interpretarPedido("Preciso de fabricantes de capacetes")!.analise,
      false,
      "“preciso” não é “preço”",
    );
    const r = interpretarPedido(
      "distribuidores de equipamentos de informática em Curitiba que entregam no interior",
    )!;
    assert.deepEqual(r.restricoes, ["que entregam no interior"]);
    assert.equal(
      interpretarPedido("procure empresas de serviços de limpeza em Recife")!
        .tipo,
      "prestador",
    );
    assert.equal(
      interpretarPedido("encontre lojas de colchões em Minas Gerais")!
        .localizacoes[0]!.uf,
      "MG",
    );
  });
  test("sem produto → null (a única ambiguidade que impede a pesquisa)", () => {
    assert.equal(interpretarPedido("Jardis, pesquise fornecedores."), null);
  });
  test("descrição para a conversa", () => {
    assert.equal(
      descreverPedido(
        interpretarPedido(
          "Pesquise distribuidores de motopeças em BH e Contagem",
        )!,
      ),
      "distribuidores de motopeças em Belo Horizonte (MG) e Contagem",
    );
  });
});

describe("tipo de fornecedor com evidência e compatibilidade", () => {
  test("distribuidora com loja online continua distribuidora (identidade prevalece)", () => {
    const t = classificarTipo({
      identidade: "Distribuidora Fictícia Alfa",
      conteudo:
        "Loja virtual, adicionar ao carrinho. Venda exclusiva para lojistas.",
    });
    assert.equal(t.tipo, "distribuidor");
    assert.equal(t.origem, "identidade");
    assert.ok(t.evidencias.length > 0);
    const rep = classificarTipo({
      identidade: "Distribuidora Fictícia",
      conteudo: "distribuidora, distribuidora, distribuidora",
    });
    assert.equal(
      new Set(rep.evidencias.map((e) => e.valor.toLowerCase())).size,
      rep.evidencias.length,
      "sem evidência repetida",
    );
  });
  test("oficina que vende peças é prestador; loja virtual é varejista", () => {
    assert.equal(
      classificarTipo({
        identidade: "Oficina Fictícia Beta",
        conteudo: "Oficina mecânica, revisão e conserto. Vendemos peças.",
      }).tipo,
      "prestador",
    );
    assert.equal(
      classificarTipo({
        identidade: "Gama Fictícia",
        conteudo: "Loja virtual. Adicionar ao carrinho. Compre agora.",
      }).tipo,
      "varejista",
    );
  });
  test("sem sinais → indeterminado (nunca chute)", () => {
    assert.equal(
      classificarTipo({
        identidade: "Empresa Fictícia",
        conteudo: "Bem-vindo ao nosso site.",
      }).tipo,
      "indeterminado",
    );
  });
  test("matriz de compatibilidade", () => {
    assert.equal(compatibilidade("distribuidor", "atacadista"), "compativel");
    assert.equal(compatibilidade("distribuidor", "varejista"), "incompativel");
    assert.equal(compatibilidade("distribuidor", "prestador"), "incompativel");
    assert.equal(compatibilidade("distribuidor", "fabricante"), "parcial");
    assert.equal(compatibilidade("fornecedor", "varejista"), "parcial");
    assert.equal(compatibilidade("prestador", "prestador"), "compativel");
    assert.equal(
      compatibilidade("fornecedor", "indeterminado"),
      "indeterminada",
    );
  });
});

describe("fontes, localização, contatos e nomes", () => {
  test("categoria da fonte", () => {
    assert.equal(
      categorizarFonte("https://www.instagram.com/p/X1/"),
      "rede_social",
    );
    assert.equal(
      categorizarFonte("https://www.instagram.com/empresaficticia/"),
      "perfil_social",
    );
    assert.equal(
      categorizarFonte("https://www.olx.com.br/autos/x"),
      "marketplace",
    );
    assert.equal(
      categorizarFonte(
        "https://www.econodata.com.br/empresas/mg/x",
        "Empresas de comércio por atacado",
      ),
      "diretorio",
    );
    assert.equal(
      categorizarFonte(
        "https://www.waze.com/live-map/x",
        "Delta Fictícia - Contagem",
      ),
      "ficha_empresa",
    );
    assert.equal(categorizarFonte("https://loja.test/blog/dicas"), "conteudo");
    assert.equal(categorizarFonte("https://alfa.test/"), "site");
  });
  test("localização: confirmada, mencionada, divergente, não confirmada; 'contagem' minúsculo não conta", () => {
    const pedidas = [{ nome: "Contagem", uf: null, ampla: false }];
    assert.equal(
      verificarLocal({
        pedidas,
        locaisPublicados: ["Contagem - MG"],
        texto: "",
        url: "https://x.test",
      }).situacao,
      "confirmada",
    );
    assert.equal(
      verificarLocal({
        pedidas,
        locaisPublicados: [],
        texto: "Atendemos BH e Contagem.",
        url: "https://x.test",
      }).situacao,
      "mencionada",
    );
    assert.equal(
      verificarLocal({
        pedidas,
        locaisPublicados: ["Curitiba - PR"],
        texto: "",
        url: "https://x.test",
      }).situacao,
      "divergente",
    );
    assert.equal(
      verificarLocal({
        pedidas,
        locaisPublicados: [],
        texto: "Faça a contagem do estoque.",
        url: "https://x.test",
      }).situacao,
      "nao_confirmada",
    );
    assert.equal(
      verificarLocal({
        pedidas: [],
        locaisPublicados: [],
        texto: "",
        url: "https://x.test",
      }).situacao,
      "nao_pedida",
    );
  });
  test("WhatsApp só quando publicado como tal; endereço", () => {
    assert.deepEqual(
      whatsapps("Tel (31) 3333-1000. WhatsApp: (31) 99999-1000").map(
        (x) => x.valor,
      ),
      ["(31) 99999-1000"],
    );
    assert.deepEqual(whatsapps("Telefone (31) 99999-1000"), []);
    assert.ok(
      enderecos(
        "Rua das Flores Fictícia, 100 - Centro, Belo Horizonte",
      )[0]!.valor.startsWith("Rua das Flores Fictícia, 100"),
    );
    assert.equal(
      enderecos(
        "Avenida Fictícia Industrial, 2000 - Contagem - MG. Fone (31) 3333-2000.",
      )[0]!.valor,
      "Avenida Fictícia Industrial, 2000 - Contagem - MG",
      "o endereço não engole o telefone",
    );
  });
  test("nome comercial: parte própria do título, não a descrição", () => {
    assert.equal(
      escolherNome({
        titulo: "Embalagens Fictícias Sigma - Atacado para empresas",
        url: "https://sigma-embalagens.test/",
      }),
      "Embalagens Fictícias Sigma",
    );
    assert.equal(
      escolherNome({
        titulo:
          "Atacado de Motopeças para Lojistas | Distribuidora Fictícia Alfa",
        url: "https://alfa-distribuidora.test/",
      }),
      "Distribuidora Fictícia Alfa",
    );
    assert.equal(
      nomeDeFicha(
        "Épsilon Motopeças Fictícia (@epsilon) • Instagram",
        "https://www.instagram.com/epsilon/",
      ),
      "Épsilon Motopeças Fictícia",
    );
    assert.equal(
      limparNome("Rho Hospitalar Fictícia — distribuidora"),
      "Rho Hospitalar Fictícia",
    );
    assert.equal(
      nucleoDoNome("Delta Distribuidora Fictícia de Motopeças - Contagem", [
        "motopeças",
        "Contagem",
      ]),
      "delta ficticia",
    );
  });
  test("consulta por localização, sem a empresa do ecossistema", () => {
    const i = interpretarPedido(
      "pesquise distribuidores de motopeças em BH e Contagem para a Nooo",
    )!;
    assert.equal(
      consultaPara(i, i.localizacoes[0]!),
      "distribuidora de motopeças Belo Horizonte MG",
    );
    assert.equal(
      consultaPara(i, i.localizacoes[1]!, true),
      "atacado de motopeças Contagem",
    );
  });
});

describe("qualificação, duplicidades e entrega", () => {
  const i = interpretarPedido(
    "Pesquise distribuidores de motopeças em Contagem",
  )!;
  const pagina = (url: string, nome: string, texto: string) =>
    avaliarPagina({
      i,
      url,
      titulo: nome,
      resumo: "",
      texto,
      suspeita: false,
      nome,
      nomeOrigem: "titulo",
      modelo: null,
      experiencias: [],
    });
  test("prestador e cidade incorreta são descartados com motivo; distribuidor confirmado", () => {
    const a = pagina(
      "https://delta.test/",
      "Delta Distribuidora Fictícia",
      "Distribuidora de motopeças. Contagem - MG. (31) 3333-2000",
    );
    assert.ok("aceito" in a && a.aceito.situacao === "confirmado");
    const b = pagina(
      "https://beta.test/",
      "Oficina Fictícia Beta",
      "Oficina mecânica de motos, revisão e conserto. Motopeças. Contagem - MG",
    );
    assert.ok("descartado" in b && /prestador/.test(b.descartado.motivo));
    const z = pagina(
      "https://zeta.test/",
      "Zeta Distribuidora Fictícia",
      "Distribuidora de motopeças. Curitiba - PR",
    );
    assert.ok(
      "descartado" in z && /fora da localização/.test(z.descartado.motivo),
    );
  });
  test("o tipo do modelo só vale ancorado; divergência registrada", () => {
    const a = avaliarPagina({
      i,
      url: "https://delta.test/",
      titulo: "Delta Distribuidora Fictícia",
      resumo: "",
      texto: "Distribuidora de motopeças. Contagem - MG.",
      suspeita: false,
      nome: "Delta Distribuidora Fictícia",
      nomeOrigem: "titulo",
      modelo: { oferece: "sim", tipo: "varejista", nome: null },
      experiencias: [],
    });
    assert.ok("aceito" in a);
    if ("aceito" in a) {
      assert.equal(a.aceito.tipo, "distribuidor");
      assert.ok(
        a.aceito.divergencias.some((d) => /modelo local sugeriu/.test(d)),
      );
    }
  });
  test("correção aprovada exclui ou reclassifica a empresa", () => {
    const exp = [
      {
        id: "e1",
        tipo: "correcao" as const,
        conteudo: "Delta Fictícia é varejista.",
        efeito: {
          nome: "Delta Distribuidora Fictícia",
          classificacao: "varejista",
        },
        aprovadaEm: "2026-12-10T12:00:00Z",
      },
    ];
    const a = avaliarPagina({
      i,
      url: "https://delta.test/",
      titulo: "Delta Distribuidora Fictícia",
      resumo: "",
      texto: "Distribuidora de motopeças. Contagem - MG.",
      suspeita: false,
      nome: "Delta Distribuidora Fictícia",
      nomeOrigem: "titulo",
      modelo: null,
      experiencias: exp,
    });
    assert.ok("descartado" in a && /varejista/.test(a.descartado.motivo));
  });
  test("duplicidade por nome (site + ficha) e entrega com tabela e WhatsApp separado", () => {
    const a = pagina(
      "https://delta.test/",
      "Delta Distribuidora Fictícia",
      "Distribuidora de motopeças. Contagem - MG. (31) 3333-2000",
    );
    const b = pagina(
      "https://delta-filial.test/",
      "Delta Distribuidora Fictícia",
      "Distribuidora de motopeças em Contagem - MG. WhatsApp (31) 98888-2000",
    );
    assert.ok("aceito" in a && "aceito" in b);
    if (!("aceito" in a) || !("aceito" in b)) return;
    const c = consolidar([a.aceito, b.aceito], [], i);
    assert.equal(c.fornecedores.length, 1);
    assert.equal(c.duplicidades, 1);
    const d: ResultadoPesquisa = {
      produto: i.produto,
      regiao: null,
      consultas: ["x"],
      ferramenta: "teste",
      fornecedores: c.fornecedores,
      marketplaces: [],
      avisos: [],
      pesquisadoEm: "2026-12-10T12:00:00Z",
      interpretacao: i,
      descartados: [],
      cobertura: [
        {
          localizacao: "Contagem",
          consultas: ["x"],
          confirmados: 1,
          provaveis: 0,
        },
      ],
      consumo: {
        consultas: 1,
        limite: 4,
        doCache: 0,
        provedores: ["serpapi/google"],
        paginasLidas: 2,
        limitePaginas: 8,
      },
    };
    const texto = resumoDaPesquisa(d, "/admin/tarefas/x");
    assert.match(
      texto,
      /\| Fornecedor \| Tipo \| Cidade \| Telefone \| WhatsApp \| Site \|/,
    );
    assert.match(
      texto,
      /\| Delta Distribuidora Fictícia \| distribuidor \| Contagem - MG \| \(31\) 3333-2000 \| \(31\) 98888-2000 \|/,
    );
    assert.match(texto, /Consultas: 1 de 4 permitidas \(serpapi\/google\)/);
  });
});
