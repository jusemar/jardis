// Formação profissional do agente 01 — Pesquisa de Fornecedores (fichas 1.0.0 e 1.1.0, 2026-12-10).
// Avaliação PROFISSIONAL com fontes SIMULADAS (dados fictícios, domínios .test), memória profissional
// (proposta → aprovação, RLS), limite de consultas configurável e reconhecimento natural.
// SEMPRE no jardis_testes. Nenhuma consulta real; nenhum crédito da SerpApi.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import {
  configuracoesPlataforma,
  experienciasAgentes,
  tarefas,
} from "@/db/schema";
import { FICHA_PESQUISA_FORNECEDORES } from "@/features/agentes/definicoes/ficha-pesquisa-fornecedores";
import type { ResultadoPesquisa } from "@/features/agentes/definicoes/pesquisa-fornecedores";
import { executarProximaTarefa } from "@/features/agentes/lib/executor";
import {
  decidirExperiencia,
  listarExperiencias,
  registrarExperiencia,
} from "@/features/agentes/lib/experiencias";
import type { FerramentasAgente } from "@/features/agentes/lib/ferramentas";
import { decidir, reconhecerAgente } from "@/features/agentes/lib/orquestrador";
import { pedidoConfirmado } from "@/features/agentes/lib/pedido-conversa";
import { criarTarefa } from "@/features/agentes/lib/tarefas";
import type { ContextoAutorizado } from "@/features/autenticacao/queries/obter-acesso";

import {
  CENARIOS,
  executarCenario,
  medir,
} from "../../scripts/avaliacao/pesquisador-cenarios";
import { admin, app, criarUsuario, idContexto, limpar } from "./apoio";

process.env.DATABASE_URL = process.env.DATABASE_URL_TESTES;
process.env.JARDIS_AGENTES_MODELO = "desligado";
assert.ok(process.env.DATABASE_URL?.includes("/jardis_testes"));

let proprietario: string;
let colaborador: string;
let nooo: string;
let ctxs: ContextoAutorizado[];

before(async () => {
  await admin.db.delete(tarefas);
  await admin.db.delete(configuracoesPlataforma);
  nooo = await idContexto("nooo");
  proprietario = await criarUsuario("proprietario", [
    { slug: "nooo", papel: "administrador" },
    { slug: "vincis", papel: "administrador" },
  ]);
  colaborador = await criarUsuario("usuario_autorizado", [
    { slug: "nooo", papel: "colaborador" },
  ]);
  ctxs = [
    {
      id: nooo,
      slug: "nooo",
      nome: "Nooo",
      tipo: "empresa",
      ficticio: true,
      papel: "administrador",
    },
    {
      id: await idContexto("vincis"),
      slug: "vincis",
      nome: "Vincis",
      tipo: "empresa",
      ficticio: true,
      papel: "administrador",
    },
  ];
});

after(async () => {
  await admin.db.delete(tarefas);
  await admin.db.delete(experienciasAgentes);
  await admin.db.delete(configuracoesPlataforma);
  await limpar();
});

describe("avaliação profissional (fontes simuladas, cinco segmentos)", () => {
  for (const c of CENARIOS)
    test(`${c.segmento}: ${c.casos.join("; ")}`, async () => {
      const x = await executarCenario(c);
      const m = medir(c, x.resultado, x.eventos);
      assert.deepEqual(m.falhas, [], `${c.id}: ${m.falhas.join(" ")}`);
      if (m.relevancia !== null) assert.equal(m.relevancia, 1, "relevância");
      if (m.precisaoDescarte !== null)
        assert.equal(m.precisaoDescarte, 1, "descarte");
      if (m.cobertura !== null) assert.equal(m.cobertura, 1, "cobertura");
      assert.equal(m.rastreabilidade, 1, "rastreabilidade");
      assert.equal(
        x.resultado.proxima,
        undefined,
        "sem Análise Comercial sem pedido",
      );
    });

  test("com pedido explícito de comparação, a Análise Comercial é acionada", async () => {
    const base = CENARIOS.find((c) => c.id === "embalagens")!;
    const x = await executarCenario({
      ...base,
      pedido: "Encontre fornecedores de embalagens e compare os preços.",
    });
    assert.equal(x.resultado.proxima?.agente, "analise-comercial");
  });
});

describe("reconhecimento natural no orquestrador", () => {
  test("pedidos naturais viram tarefa com a interpretação completa", () => {
    for (const f of [
      "Quem vende colchões no atacado?",
      "Preciso de fabricantes de capacetes.",
      "Encontre fornecedores de material hospitalar.",
      "Pesquise distribuidores de motopeças em BH e Contagem.",
    ]) {
      const d = decidir(f, "proprietario", ctxs);
      assert.equal(d.tipo, "tarefa", f);
      if (d.tipo === "tarefa")
        assert.ok(d.entendimento?.startsWith("Entendi:"), f);
    }
  });
  test("localização provavelmente errada (transcrição): pergunta antes de pesquisar; “sim” confirma", () => {
    const d = decidir(
      "Jardis, pesquise distribuidores de motopeças em Belo Horizonte de Contagem.",
      "proprietario",
      ctxs,
    );
    assert.equal(d.tipo, "pergunta", "nenhuma tarefa e nenhuma consulta");
    if (d.tipo !== "pergunta") return;
    assert.match(d.texto, /Você quis dizer Belo Horizonte e Contagem\?/);
    assert.equal(pedidoConfirmado("Contagem fica perto", d.texto), null);
    const pedido = pedidoConfirmado("Sim, pode pesquisar.", d.texto);
    assert.ok(pedido && /Belo Horizonte e Contagem/.test(pedido), pedido ?? "");
    const t = decidir(pedido!, "proprietario", ctxs);
    assert.equal(t.tipo, "tarefa");
    if (t.tipo === "tarefa")
      assert.deepEqual(
        (
          t.entrada as { localizacoes: { nome: string; uf: string }[] }
        ).localizacoes.map((l) => `${l.nome}/${l.uf}`),
        ["Belo Horizonte/MG", "Contagem/MG"],
      );
  });

  test("formulações naturais da mesma localização: as mesmas duas cidades, com o estado", () => {
    for (const f of [
      "Pesquise distribuidores de motopeças em BH e Contagem.",
      "Pesquise distribuidores de motopeças em Belo Horizonte e Contagem.",
      "Pesquise distribuidores de motopeças nas cidades de Belo Horizonte e Contagem.",
      "Pesquise distribuidores de motopeças em Belo Horizonte e Contagem, Minas Gerais.",
      "Pesquise distribuidores de motopeças nas cidades de Belo Horizonte e Contagem, em Minas Gerais.",
      "Pesquise distribuidores de motopeças em Belo Horizonte (MG) e Contagem (MG).",
    ]) {
      const d = decidir(f, "proprietario", ctxs);
      assert.equal(d.tipo, "tarefa", f);
      if (d.tipo === "tarefa")
        assert.deepEqual(
          (
            d.entrada as { localizacoes: { nome: string; uf: string }[] }
          ).localizacoes.map((l) => `${l.nome}/${l.uf}`),
          ["Belo Horizonte/MG", "Contagem/MG"],
          f,
        );
    }
  });

  test("perguntas sobre registros não viram pesquisa", () => {
    for (const f of [
      "Quem vende colchões que já temos registrados?",
      "Quem fornece kit de transmissão para a Nooo?",
      "Qual o telefone da Distribuidora Horizonte?",
    ])
      assert.equal(reconhecerAgente(f), null, f);
  });
});

// Simulador mínimo para o executor real (com banco): uma distribuidora e uma oficina fictícias.
function simulador(): FerramentasAgente & { consultas: string[] } {
  const consultas: string[] = [];
  return {
    origem: "simulador-de-teste",
    consultas,
    async busca(consulta) {
      consultas.push(consulta);
      return {
        ok: true,
        motor: "simulador",
        injecao: [],
        ms: 1,
        resultados: [
          {
            titulo: "Ômega Distribuidora Fictícia",
            url: "https://omega-dist.test/",
            resumo: "",
          },
          {
            titulo: "Oficina Fictícia Psi",
            url: "https://psi-oficina.test/",
            resumo: "",
          },
        ],
      };
    },
    async pagina(url) {
      const texto = url.includes("omega")
        ? "Ômega Distribuidora Fictícia — distribuidora de motopeças. Contagem - MG. (31) 3100-0001"
        : "Oficina Fictícia Psi — oficina mecânica, revisão e conserto de motos, motopeças. Contagem - MG.";
      return { ok: true, texto, robots: true, injecao: [], ms: 1 };
    },
  };
}

async function tarefaDePesquisa(entrada: object) {
  const { tarefa } = await comEscopo(
    { usuarioId: proprietario, contextoId: nooo, modo: "contexto" },
    (tx) =>
      criarTarefa(tx, {
        contextoId: nooo,
        solicitanteId: proprietario,
        agente: "pesquisa-fornecedores",
        objetivo: `Pesquisa ${JSON.stringify(entrada)}`,
        entrada,
        etapasPrevistas: 5,
        origem: null,
      }),
  );
  return tarefa.id;
}
async function resultado(id: string) {
  const [t] = await admin.db.select().from(tarefas).where(eq(tarefas.id, id));
  return t!;
}

describe("memória profissional: proposta, aprovação e aplicação (RLS)", () => {
  beforeEach(async () => {
    await admin.db.delete(experienciasAgentes);
  });
  test("só o proprietário registra; proposta não vale; aprovada vale na próxima tarefa", async () => {
    await assert.rejects(
      registrarExperiencia(
        colaborador,
        {
          agente: "pesquisa-fornecedores",
          tipo: "correcao",
          conteudo: "Ômega Fictícia não atende.",
          efeito: { nome: "Ômega Distribuidora Fictícia", excluir: true },
        },
        app.db,
      ),
      "colaborador não registra experiência (RLS)",
    );
    const e = await registrarExperiencia(
      proprietario,
      {
        agente: "pesquisa-fornecedores",
        tipo: "correcao",
        conteudo:
          "Ômega Distribuidora Fictícia não atende pedidos de distribuidor.",
        efeito: { nome: "Ômega Distribuidora Fictícia", excluir: true },
      },
      app.db,
    );
    assert.equal(e.estado, "proposta");
    assert.equal(e.versaoFicha, FICHA_PESQUISA_FORNECEDORES.versao);

    const entrada = {
      produto: "motopeças",
      regiao: null,
      tipo: "distribuidor",
      localizacoes: [{ nome: "Contagem", uf: null, ampla: false }],
    };
    const t1 = await tarefaDePesquisa(entrada);
    assert.equal(await executarProximaTarefa(simulador()), t1);
    const r1 = (await resultado(t1)).resultado as { dados: ResultadoPesquisa };
    assert.ok(
      r1.dados.fornecedores.some((f) => /Ômega/.test(f.nome)),
      "proposta ainda não vale",
    );
    assert.ok(
      r1.dados.descartados!.some(
        (d) => /Psi/.test(d.nome) && /prestador/.test(d.motivo),
      ),
    );

    // Colaborador não vê propostas; vê só aprovadas.
    assert.equal(
      (await listarExperiencias(colaborador, "pesquisa-fornecedores", app.db))
        .length,
      0,
    );
    await decidirExperiencia(proprietario, e.id, "aprovada", null, app.db);
    assert.equal(
      (await listarExperiencias(colaborador, "pesquisa-fornecedores", app.db))
        .length,
      1,
    );
    // Colaborador não aprova nem arquiva (RLS).
    assert.equal(
      await decidirExperiencia(colaborador, e.id, "arquivada", null, app.db),
      null,
    );

    await admin.db.delete(tarefas);
    const t2 = await tarefaDePesquisa({ ...entrada, produto: "motopeças " });
    assert.equal(await executarProximaTarefa(simulador()), t2);
    const r2 = (await resultado(t2)).resultado as { dados: ResultadoPesquisa };
    assert.ok(
      !r2.dados.fornecedores.some((f) => /Ômega/.test(f.nome)),
      "aprovada vale",
    );
    assert.ok(
      r2.dados.descartados!.some(
        (d) => /Ômega/.test(d.nome) && /correção aprovada/.test(d.motivo),
      ),
    );

    // Arquivada deixa de valer; nada é apagado.
    await decidirExperiencia(proprietario, e.id, "arquivada", "teste", app.db);
    const [linha] = await admin.db
      .select()
      .from(experienciasAgentes)
      .where(eq(experienciasAgentes.id, e.id));
    assert.equal(linha?.estado, "arquivada");
  });
});

describe("limite de consultas por tarefa (Configurações → Pesquisa)", () => {
  test("o executor respeita o limite configurado e declara a localização não pesquisada", async () => {
    await admin.db.delete(tarefas);
    await admin.db.insert(configuracoesPlataforma).values({
      chave: "pesquisa",
      valor: {
        serpapiAtiva: true,
        mecanismoPreferido: "google",
        limiteMensalAutorizado: null,
        duckduckgoAutomatico: true,
        cacheHoras: 24,
        consultasPorTarefa: 1,
      },
    });
    const id = await tarefaDePesquisa({
      produto: "motopeças",
      regiao: null,
      tipo: "distribuidor",
      localizacoes: [
        { nome: "Contagem", uf: null, ampla: false },
        { nome: "Betim", uf: null, ampla: false },
      ],
    });
    const s = simulador();
    assert.equal(await executarProximaTarefa(s), id);
    const t = await resultado(id);
    assert.equal(t.estado, "concluida");
    assert.equal(s.consultas.length, 1);
    const d = (t.resultado as { dados: ResultadoPesquisa }).dados;
    assert.equal(d.consumo?.limite, 1);
    assert.ok(
      d.avisos.some((a) => /Betim/.test(a)),
      d.avisos.join(" | "),
    );
    await admin.db.delete(configuracoesPlataforma);
  });
});
