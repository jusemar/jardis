// Formação profissional do agente 01 — Pesquisa de Fornecedores (fichas 1.0.0 e 1.1.0): competências puras.
// Dados fictícios; nenhuma rede, nenhum banco.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { mencionaProduto } from "@/features/agentes/lib/extracao-pagina";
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
  avaliarQualidade,
  chaveConsulta,
  estrategiasPara,
  META_CONFIRMADOS,
  proximaAcao,
} from "@/features/agentes/lib/sourcing/estrategia";
import {
  blocoDaEmpresa,
  ehLocalidade,
  formaDeDiretorio,
  semLocalidade,
  telefoneDeOutroEstado,
  ufDoEndereco,
} from "@/features/agentes/lib/sourcing/identidade";
import {
  compatibilidade,
  descreverPedido,
  interpretarPedido,
} from "@/features/agentes/lib/sourcing/interpretacao";
import {
  avaliarFicha,
  avaliarPagina,
  complementarComMapa,
  consolidar,
} from "@/features/agentes/lib/sourcing/qualificacao";
import type { ResultadoPesquisa } from "@/features/agentes/lib/sourcing/tipos";
import {
  lugaresLocais,
  parametrosSerpApi,
} from "@/features/pesquisa/lib/serpapi";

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
      "distribuidores de motopeças em Belo Horizonte (MG) e Contagem (MG)",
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
      "atacado de motopeças Contagem MG",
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

// ---------------------------------------------------------------------------------------------------
// Ficha 1.1.0 (2026-12-10): falhas comprovadas na tarefa real d4fbc351, reproduzidas com dados fictícios.

describe("identidade empresarial e coerência (ficha 1.1.0)", () => {
  test("localidade nunca vira nome de empresa", () => {
    const locais = ["Fortaleza"];
    assert.equal(ehLocalidade("Fortaleza, CE", locais), true);
    assert.equal(ehLocalidade("Fortaleza CE", locais), true);
    assert.equal(ehLocalidade("Curitiba/PR"), true);
    assert.equal(ehLocalidade("Beta Limpeza Fictícia", locais), false);
    assert.equal(
      escolherNome({
        titulo: "Gama Higiene Fictícia | Fortaleza CE",
        url: "https://www.facebook.com/gamahigieneficticia/",
        locais,
      }),
      "Gama Higiene Fictícia",
    );
    assert.equal(
      nomeDeFicha(
        "Beta Limpeza Fictícia (@beta) · Fortaleza, CE",
        "https://www.instagram.com/beta/",
        locais,
      ),
      "Beta Limpeza Fictícia",
    );
    assert.equal(
      semLocalidade("Delta Limpeza Fictícia em Fortaleza - CE", locais),
      "Delta Limpeza Fictícia",
    );
    assert.equal(
      semLocalidade("Distribuidora de Fortaleza Fictícia", locais),
      "Distribuidora de Fortaleza Fictícia",
    );
    assert.equal(
      escolherNome({
        titulo: "OMEGA DISTRIBUIDORA FICTÍCIA DE LIMPEZA ...",
        url: "https://mapa-ficticio.test/p/123",
      }),
      "OMEGA DISTRIBUIDORA FICTÍCIA DE LIMPEZA",
    );
  });
  test("diretório: ficha de uma empresa × lista de várias", () => {
    assert.equal(
      formaDeDiretorio(
        "https://guia-ficticio.test/empresa/12345/delta",
        "Delta Fictícia em Recife - PE",
      ),
      "ficha",
    );
    assert.equal(
      formaDeDiretorio(
        "https://guia-ficticio.test/ferramentas-recife/pagina2",
        "Ferramentas em Recife - Guia/pagina2",
      ),
      "lista",
    );
    assert.equal(
      formaDeDiretorio(
        "https://cnpj-ficticio.test/empresas/pe/recife/4744",
        "Comércio de ferramentas",
        "178 empresas ativas",
      ),
      "lista",
    );
    assert.equal(
      formaDeDiretorio(
        "https://fabricante-ficticio.test/onde-comprar/page/2/",
        "Arquivo de Pernambuco - Revendas",
      ),
      "lista",
    );
    assert.equal(
      formaDeDiretorio("https://alfa-distribuidora.test/", "Alfa"),
      null,
    );
    assert.equal(
      categorizarFonte(
        "https://guia-ficticio.test/empresa/12345/delta",
        "Delta Fictícia em Recife - PE",
      ),
      "ficha_diretorio",
    );
  });
  test("bloco da empresa não mistura dados de outras empresas da página", () => {
    const texto = `Outras: Zeta Fictícia (19) 3999-0000. ${"x ".repeat(300)}Delta Fictícia — Rua A, 10 - Recife - PE. (81) 3200-5000`;
    const bloco = blocoDaEmpresa(texto, "Delta Fictícia");
    assert.ok(bloco.includes("(81) 3200-5000"));
    assert.ok(!bloco.includes("(19) 3999-0000"));
  });
  test("DDD de outro estado é apontado; 0800 não; endereço de outra UF", () => {
    assert.equal(telefoneDeOutroEstado("(11) 4000-7000", "CE"), "SP");
    assert.equal(telefoneDeOutroEstado("(85) 3200-5000", "CE"), null);
    assert.equal(telefoneDeOutroEstado("0800 123 4567", "CE"), null);
    assert.equal(telefoneDeOutroEstado("(31) 3333-0000", null), null);
    assert.equal(
      ufDoEndereco(
        "Rua Fictícia, 10, Vila Fictícia, Redenção-PA, CEP 68552-670",
      ),
      "PA",
    );
    assert.equal(
      ufDoEndereco("Rua Fictícia, 200 - Centro, Fortaleza - CE"),
      "CE",
    );
  });
  test("produto em forma composta e localidade “Cidade (UF)”", () => {
    assert.equal(
      mencionaProduto("MG MOTO PECAS FICTÍCIA em Contagem", "motopeças"),
      true,
    );
    assert.equal(mencionaProduto("Auto-peças e acessórios", "autopeças"), true);
    assert.equal(
      mencionaProduto("Bicicletas e acessórios", "motopeças"),
      false,
    );
    const i = interpretarPedido(
      "pesquise distribuidores de motopeças em Belo Horizonte (MG) e Contagem",
    )!;
    assert.deepEqual(
      i.localizacoes.map((l) => [l.nome, l.uf]),
      [
        ["Belo Horizonte", "MG"],
        ["Contagem", "MG"],
      ],
    );
  });
});

describe("avaliação e reformulação limitadas (ficha 1.1.0)", () => {
  const i = interpretarPedido(
    "Pesquise distribuidores de ferramentas elétricas em Recife e Olinda",
  )!;
  const [recife, olinda] = i.localizacoes;
  const base = {
    i,
    lugares: [recife!, olinda!],
    aceitos: [] as never[],
    // Plano da ficha 1.2.0: mapa e web já feitos nas duas cidades.
    feitas: [
      "distribuidora de ferramentas elétricas Recife PE",
      "distribuidora de ferramentas elétricas Olinda PE",
      {
        consulta: "distribuidora de ferramentas elétricas Recife PE",
        mecanismo: "google_maps" as const,
      },
      {
        consulta: "distribuidora de ferramentas elétricas Olinda PE",
        mecanismo: "google_maps" as const,
      },
    ],
    verificados: new Set<string>(),
    restantes: 2,
    rodadasSemNovos: 0,
  };
  test("sem resultado: nova formulação, nunca uma consulta equivalente", () => {
    const a = proximaAcao({
      ...base,
      avaliacao: avaliarQualidade([], [recife!, olinda!]),
    });
    assert.equal(a.acao, "pesquisar");
    if (a.acao === "pesquisar") {
      const ja = base.feitas.map((x) =>
        typeof x === "string"
          ? chaveConsulta(x)
          : chaveConsulta(x.consulta, x.mecanismo),
      );
      assert.equal(
        ja.includes(
          chaveConsulta(a.estrategia.consulta, a.estrategia.mecanismo),
        ),
        false,
      );
      assert.equal(a.estrategia.tipo, "sinonimo");
    }
    assert.equal(
      chaveConsulta("distribuidora de ferramentas em Recife"),
      chaveConsulta("Recife distribuidora ferramentas"),
    );
  });
  test("reformula primeiro onde menos se tentou", () => {
    const a = proximaAcao({
      ...base,
      avaliacao: avaliarQualidade([], [recife!, olinda!]),
      tentativas: { "Recife (PE)": 2, "Olinda (PE)": 1 },
    });
    assert.ok(a.acao === "pesquisar" && /Olinda/.test(a.estrategia.consulta));
  });
  test("encerra com motivo: orçamento, sem novos, estratégias esgotadas, qualidade suficiente", () => {
    const av = avaliarQualidade([], [recife!, olinda!]);
    const o = proximaAcao({ ...base, avaliacao: av, restantes: 0 });
    assert.ok(
      o.acao === "encerrar" &&
        /Orçamento de consultas/.test(o.motivo) &&
        /Olinda/.test(o.motivo),
    );
    const s = proximaAcao({ ...base, avaliacao: av, rodadasSemNovos: 2 });
    assert.ok(
      s.acao === "encerrar" && /não trouxeram candidatos novos/.test(s.motivo),
    );
    const todas = [recife!, olinda!].flatMap((l) =>
      estrategiasPara(i, l).map((e) => ({
        consulta: e.consulta,
        mecanismo: e.mecanismo,
      })),
    );
    const e = proximaAcao({
      ...base,
      avaliacao: av,
      feitas: todas,
      restantes: 9,
    });
    assert.ok(e.acao === "encerrar" && /esgotadas/.test(e.motivo));
    const ok = proximaAcao({
      ...base,
      avaliacao: av.map((x) => ({
        ...x,
        situacao: "atendida" as const,
        confirmados: 1,
      })),
    });
    assert.ok(ok.acao === "encerrar" && /Qualidade suficiente/.test(ok.motivo));
  });
  test("parcial: verifica o candidato promissor pelo nome e cidade", () => {
    const f = {
      nome: "Omicron Distribuidora Fictícia",
      situacao: "provavel",
      tipo: "distribuidor",
      compatibilidade: "compativel",
      cidade: "Recife - PE",
      semSiteProprio: true,
      tipoFonte: "ficha_diretorio",
    } as never;
    const av = avaliarQualidade([f], [recife!]);
    assert.equal(av[0]!.situacao, "parcial");
    const a = proximaAcao({
      ...base,
      lugares: [recife!],
      aceitos: [f],
      avaliacao: av,
    });
    assert.ok(a.acao === "pesquisar" && a.estrategia.tipo === "verificacao");
    if (a.acao === "pesquisar")
      assert.equal(
        a.estrategia.consulta,
        '"Omicron Distribuidora Fictícia" Recife PE',
      );
  });
});

describe("resultados locais da SerpApi (mesma resposta, sem consulta adicional)", () => {
  test("bloco local_results.places normalizado; sem site → endereço público do mapa", () => {
    const r = lugaresLocais(
      {
        places: [
          {
            title: "Lambda Embalagens Fictícia",
            type: "Fabricante de embalagens",
            address: "Rua Fictícia, 10 - Joinville - SC",
            phone: "(47) 3000-1000",
            place_id: "123456",
          },
          {
            title: "Mu Fictícia",
            links: {
              website: "https://mu-ficticia.test/",
              phone: "(47) 3000-2000",
            },
          },
          { type: "sem título" },
        ],
      },
      "google",
      9,
    );
    assert.equal(r.length, 2);
    assert.equal(r[0]!.url, "https://maps.google.com/?cid=123456");
    assert.equal(r[0]!.local?.categoria, "Fabricante de embalagens");
    assert.equal(r[0]!.posicao, 9);
    assert.equal(r[1]!.url, "https://mu-ficticia.test/");
    assert.equal(r[1]!.local?.telefone, "(47) 3000-2000");
  });
});

describe("Google Maps pela SerpApi (ficha 1.2.0)", () => {
  test("parâmetros: engine google_maps, type=search, cidade no q, paginação por start", () => {
    const q = parametrosSerpApi(
      {
        consulta: "distribuidora de embalagens Curitiba PR",
        maximo: 20,
        mecanismo: "google_maps",
        local: "Curitiba",
        inicio: 20,
      },
      "chave-ficticia",
      "Curitiba,State of Parana,Brazil",
    );
    assert.equal(q.get("engine"), "google_maps");
    assert.equal(q.get("type"), "search");
    assert.equal(q.get("start"), "20");
    assert.equal(q.get("location"), null);
    assert.equal(q.get("hl"), "pt-br");
  });

  test("lista do Maps: website direto, data_cid, até o máximo pedido", () => {
    const lista = Array.from({ length: 25 }, (_, n) => ({
      title: `Empresa Fictícia ${n}`,
      type: "Distribuidor",
      data_cid: String(1000 + n),
      ...(n === 0 ? { website: "https://empresa0.test/" } : {}),
    }));
    const r = lugaresLocais(lista, "google_maps", 1, 20);
    assert.equal(r.length, 20);
    assert.equal(r[0]!.url, "https://empresa0.test/");
    assert.equal(r[1]!.url, "https://maps.google.com/?cid=1001");
    assert.equal(r[1]!.mecanismo, "google_maps");
  });
});

describe("categoria do mapa, abrangência e mecanismos (ficha 1.2.0)", () => {
  const i = interpretarPedido(
    "distribuidores de material elétrico em Londrina",
  )!;
  const ficha = (nome: string, categoria: string, telefone: string) =>
    avaliarFicha({
      i,
      url: "https://maps.google.com/?cid=1",
      titulo: nome,
      resumo: `${categoria} · Rua Fictícia, 1 - Londrina - PR · ${telefone}`,
      nome,
      categoria: "local_empresa",
      experiencias: [],
      local: {
        categoria,
        endereco: "Rua Fictícia, 1 - Londrina - PR",
        telefone,
        site: null,
      },
    });

  test("a categoria do mapa sozinha não confirma a atividade (atacado/distribuição)", () => {
    const a = ficha(
      "Casa Tau Fictícia",
      "Distribuidor de material elétrico",
      "(43) 3000-1002",
    );
    assert.ok("aceito" in a);
    if ("aceito" in a) {
      assert.equal(a.aceito.situacao, "provavel");
      assert.equal(a.aceito.tipoOrigem, "conteudo");
      assert.ok(a.aceito.divergencias.some((d) => /categoria do mapa/.test(d)));
    }
    const b = ficha(
      "Distribuidora Elétrica Sigma Fictícia",
      "Distribuidor de material elétrico",
      "(43) 3000-1001",
    );
    assert.ok("aceito" in b && b.aceito.situacao === "confirmado");
  });

  test("um confirmado não encerra a cidade enquanto falta uma fonte pertinente", () => {
    const londrina = i.localizacoes[0]!;
    const f = ficha(
      "Distribuidora Elétrica Sigma Fictícia",
      "Distribuidor de material elétrico",
      "(43) 3000-1001",
    );
    assert.ok("aceito" in f);
    if (!("aceito" in f)) return;
    const so = avaliarQualidade([f.aceito], [londrina], {
      "Londrina (PR)": ["mapa"],
      Londrina: ["mapa"],
    });
    assert.equal(so[0]!.situacao, "parcial");
    assert.deepEqual(so[0]!.faltaFonte, ["web"]);
    const acao = proximaAcao({
      i,
      lugares: [londrina],
      avaliacao: so,
      aceitos: [f.aceito],
      feitas: [
        {
          consulta: estrategiasPara(i, londrina)[0]!.consulta,
          mecanismo: "google_maps",
        },
      ],
      verificados: new Set(),
      restantes: 3,
      rodadasSemNovos: 0,
    });
    assert.ok(acao.acao === "pesquisar" && !acao.estrategia.mecanismo);
    const ambos = avaliarQualidade([f.aceito], [londrina], {
      [so[0]!.localizacao]: ["mapa", "web"],
    });
    assert.equal(ambos[0]!.situacao, "atendida");
    const tres = avaliarQualidade(
      Array.from({ length: META_CONFIRMADOS }, () => f.aceito),
      [londrina],
      { [so[0]!.localizacao]: ["mapa"] },
    );
    assert.equal(tres[0]!.situacao, "atendida");
  });

  test("regional: o mapa vem primeiro; a mesma frase na web não é consulta equivalente", () => {
    const e = estrategiasPara(i, i.localizacoes[0]!);
    assert.equal(e[0]!.mecanismo, "google_maps");
    assert.equal(e[1]!.mecanismo, undefined);
    assert.notEqual(
      chaveConsulta(e[0]!.consulta, "google_maps"),
      chaveConsulta(e[1]!.consulta),
    );
    const nacional = estrategiasPara(
      interpretarPedido("distribuidores de material elétrico")!,
      null,
    );
    assert.ok(nacional.every((x) => !x.mecanismo));
  });

  test("site lido de empresa do mapa: telefone e endereço do mapa completam, como trecho do buscador", () => {
    const f = ficha(
      "Distribuidora Elétrica Sigma Fictícia",
      "Distribuidor",
      "(43) 3000-1001",
    );
    assert.ok("aceito" in f);
    if (!("aceito" in f)) return;
    const x = structuredClone(f.aceito);
    x.contatos.telefones = [];
    x.enderecos = [];
    x.naoEncontrado = ["telefone comercial", "endereço", "CNPJ"];
    complementarComMapa(
      x,
      {
        telefone: "(43) 3000-1001",
        endereco: "Rua Fictícia, 1 - Londrina - PR",
      },
      "https://sigma.test/",
    );
    assert.equal(x.contatos.telefones[0]!.condicao, "trecho_do_buscador");
    assert.equal(x.enderecos?.length, 1);
    assert.deepEqual(x.naoEncontrado, ["CNPJ"]);
  });
});

describe("interpretação geográfica (IBGE local, ficha 1.3.0)", () => {
  const lugares = (t: string) =>
    (interpretarPedido(t)?.localizacoes ?? []).map(
      (l) => `${l.nome}|${l.uf ?? "-"}${l.ampla ? "|ampla" : ""}`,
    );
  test("formulações naturais da mesma localização = as mesmas duas cidades com o estado", () => {
    for (const f of [
      "distribuidores de motopeças em BH e Contagem.",
      "distribuidores de motopeças em Belo Horizonte e Contagem.",
      "distribuidores de motopeças nas cidades de Belo Horizonte e Contagem.",
      "distribuidores de motopeças em Belo Horizonte e Contagem, Minas Gerais.",
      "distribuidores de motopeças nas cidades de Belo Horizonte e Contagem, em Minas Gerais.",
      "distribuidores de motopeças em Belo Horizonte (MG) e Contagem (MG).",
    ])
      assert.deepEqual(lugares(f), ["Belo Horizonte|MG", "Contagem|MG"], f);
  });
  test("nomes compostos, estados diferentes, estado, país, região e exterior", () => {
    assert.deepEqual(
      lugares(
        "fornecedores de café em São José dos Campos e Ribeirão das Neves",
      ),
      ["São José dos Campos|SP", "Ribeirão das Neves|MG"],
    );
    assert.deepEqual(lugares("fornecedores de café em Campinas e Curitiba"), [
      "Campinas|SP",
      "Curitiba|PR",
    ]);
    assert.deepEqual(lugares("atacadistas de tecidos em Minas Gerais"), [
      "Minas Gerais|MG|ampla",
    ]);
    assert.deepEqual(lugares("importadores de vinho no Brasil"), [
      "Brasil|-|ampla",
    ]);
    assert.deepEqual(
      lugares("fabricantes de embalagens na região metropolitana de Curitiba"),
      ["Região Metropolitana de Curitiba|PR|ampla"],
    );
    assert.deepEqual(
      lugares("fornecedores de couro em Buenos Aires, Argentina"),
      ["Buenos Aires, Argentina|-"],
    );
    assert.deepEqual(lugares("distribuidores de peças em aço inox em Recife"), [
      "Recife|PE",
    ]);
  });
  test("homônimos: o estado citado ou o das outras cidades decide; sem contexto, premissa declarada", () => {
    assert.deepEqual(
      lugares("distribuidores de bebidas em Santa Maria, no Rio Grande do Sul"),
      ["Santa Maria|RS"],
    );
    const i = interpretarPedido("distribuidores de bebidas em Santa Maria")!;
    assert.equal(i.localizacoes[0]!.uf, null);
    assert.ok(i.premissas.some((p) => /existe em 2 estados/.test(p)));
  });
  test("erros de transcrição/grafia pedem esclarecimento (nenhum lugar é pesquisado)", () => {
    const a = interpretarPedido(
      "pesquise distribuidores de motopeças em Belo Horizonte de Contagem",
    )!;
    assert.equal(a.localizacoes.length, 0);
    assert.equal(a.esclarecimento?.sugestao, "Belo Horizonte e Contagem");
    const b = interpretarPedido("distribuidores de papel em Contajem")!;
    assert.match(b.esclarecimento?.pergunta ?? "", /Contagem \(MG\)/);
    // Nome real com “de” não é erro: Rio de Janeiro, Ribeirão das Neves.
    assert.equal(
      interpretarPedido("distribuidores de papel no Rio de Janeiro")!
        .esclarecimento,
      undefined,
    );
  });
});

describe("sinais independentes da atividade (ficha 1.3.0)", () => {
  const i = interpretarPedido("distribuidores de autopeças em Uberlândia")!;
  const ficha = (nome: string, categoria: string, resumo = "") =>
    avaliarFicha({
      i,
      url: "https://maps.google.com/?cid=9",
      titulo: nome,
      resumo: `${categoria} · Av. Fictícia, 1 - Uberlândia - MG · (34) 3000-0000 ${resumo}`,
      nome,
      categoria: "local_empresa",
      experiencias: [],
      local: {
        categoria,
        endereco: "Av. Fictícia, 1 - Uberlândia - MG",
        telefone: "(34) 3000-0000",
        site: null,
      },
    });
  test("distribuidora cadastrada como loja: contraditório → a verificar, não descartada", () => {
    const a = ficha("Distribuidora Fictícia Lambda", "Loja de autopeças");
    assert.ok("aceito" in a);
    if ("aceito" in a) {
      assert.equal(a.aceito.situacao, "provavel");
      assert.ok(
        a.aceito.pendencias?.includes(
          "evidências contraditórias sobre a atividade",
        ),
      );
    }
  });
  test("loja sem nenhum sinal de atacado: descartada com o motivo", () => {
    const a = ficha("Mu Fictícia", "Loja de autopeças");
    assert.ok("descartado" in a);
  });
  test("nome sem a palavra, mas atacado no resumo + categoria compatível: confirmável por terceiros", () => {
    const a = ficha(
      "Kappa Peças Fictícia",
      "Distribuidor de autopeças",
      "Venda no atacado para lojistas.",
    );
    assert.ok("aceito" in a);
    if ("aceito" in a) {
      assert.equal(a.aceito.situacao, "confirmado");
      assert.equal(a.aceito.confirmacao, "fonte_terceiros");
    }
  });
  test("um único sinal (só o nome ou só a categoria) não confirma", () => {
    const a = ficha("Distribuidora Fictícia Nu", "Autopeças");
    assert.ok("aceito" in a && a.aceito.situacao === "provavel");
  });
});
