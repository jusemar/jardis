// Inteligência híbrida dos agentes (2026-12-11) no banco jardis_testes, com dados fictícios e
// SIMULADORES (Vercel AI Gateway, OpenAI, EgressGuard, central). Nenhuma chamada externa real,
// nenhum crédito consumido.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import {
  configuracoesPlataforma,
  consumoServicos,
  credenciaisProvedores,
  tarefas,
} from "@/db/schema";
import type { FerramentasAgente } from "@/features/agentes/lib/ferramentas";
import { criarModeloDoAgente } from "@/features/agentes/lib/modelo-agente";
import { criarTarefa } from "@/features/agentes/lib/tarefas";
import { ferramentasComWebSearch } from "@/features/pesquisa/lib/openai-web-search";
import {
  AGENTE_IA_PADRAO,
  type AgenteIA,
} from "@/features/plataforma/constants/configuracoes";
import { autorizarChamadaExterna } from "@/features/plataforma/lib/chamada-externa";
import {
  salvarConfiguracao,
  salvarCredencial,
} from "@/features/plataforma/lib/configuracoes-servidor";

import { admin, app, criarUsuario, idContexto, limpar } from "./apoio";

process.env.DATABASE_URL = process.env.DATABASE_URL_TESTES;
assert.ok(process.env.DATABASE_URL?.includes("/jardis_testes"));

const CHAVE_GATEWAY = "vercel-gateway-ficticia-0123456789";
const MUSE = "meta/muse-ember-1.1";
const LUNA_GW = "openai/gpt-6-luna";

let dono: string;
let nooo: string;

async function zerar() {
  await admin.db.delete(consumoServicos);
  await admin.db.delete(configuracoesPlataforma);
  await admin.db.delete(credenciaisProvedores);
  await admin.db.delete(tarefas);
}

before(async () => {
  nooo = await idContexto("nooo");
  dono = await criarUsuario("proprietario", [
    { slug: "nooo", papel: "administrador" },
  ]);
  await zerar();
});
after(async () => {
  await zerar();
  await limpar();
});

let sequencia = 0;
async function novaTarefa() {
  // Produto diferente a cada tarefa: pedidos idênticos em aberto são reaproveitados pelo orquestrador.
  const produto = `embalagens fictícias ${++sequencia}`;
  const { tarefa } = await comEscopo(
    { usuarioId: dono, contextoId: nooo, modo: "contexto" },
    (tx) =>
      criarTarefa(tx, {
        contextoId: nooo,
        solicitanteId: dono,
        agente: "pesquisa-fornecedores",
        objetivo: `Pesquisar fornecedores de ${produto}`,
        entrada: { produto, regiao: null },
        etapasPrevistas: 5,
        origem: null,
      }),
  );
  return tarefa.id;
}

const preco = (modelo: string, o: Record<string, unknown> = {}) => ({
  provedor: "vercel",
  modelo,
  entradaPorMilhaoUSD: 0.1,
  saidaPorMilhaoUSD: 0.5,
  cacheEntradaPorMilhaoUSD: 0.01,
  fonte: "https://vercel.com/ai-gateway/models",
  versao: "teste",
  atualizadoEm: "2026-12-11",
  pesquisaPorMilUSD: 10,
  ...o,
});

async function liberarTudo(
  o: { precos?: unknown[]; orcamento?: Record<string, unknown> } = {},
) {
  await salvarCredencial(dono, "vercel", CHAVE_GATEWAY, app.db);
  await salvarConfiguracao(
    dono,
    "ia",
    {
      provedorPadrao: "ollama",
      modelos: { openai: "", vercel: "", gemini: "", anthropic: "" },
      autorizados: {
        openai: false,
        vercel: true,
        gemini: false,
        anthropic: false,
      },
      precos: o.precos ?? [preco(MUSE), preco(LUNA_GW)],
      dadosPermitidos: ["publico", "geral"],
    },
    app.db,
  );
  await salvarConfiguracao(
    dono,
    "orcamento",
    {
      servicosPagos: true,
      limiteDiarioUSD: 1,
      limiteMensalUSD: 1,
      limitePorSolicitacaoUSD: 0.25,
      limitePorTarefaUSD: 0.25,
      ...o.orcamento,
    },
    app.db,
  );
}

const pedidoBase = (tarefaId: string, o: Record<string, unknown> = {}) => ({
  usuarioId: dono,
  contextoId: nooo,
  tarefaId,
  agente: "pesquisa-fornecedores",
  provedor: "vercel" as const,
  modelo: MUSE,
  valorUSD: () => 0.01,
  limiteAgenteUSD: 0.25,
  db: app.db,
  ...o,
});

describe("Portão das chamadas pagas dos agentes", () => {
  beforeEach(zerar);

  test("bloqueios em cadeia: nada é reservado até TUDO estar presente", async () => {
    const t = await novaTarefa();
    const motivo = async (o: Record<string, unknown> = {}) => {
      const r = await autorizarChamadaExterna(pedidoBase(t, o));
      return r.ok ? "ok" : r.motivo;
    };
    assert.match(await motivo(), /não autorizado/);
    await liberarTudo({ precos: [] });
    assert.match(await motivo(), /preço/);
    await liberarTudo({ precos: [preco(MUSE, { validoAte: "2026-01-01" })] });
    assert.match(await motivo(), /vencido/, "promoção vencida não vale");
    await liberarTudo({
      precos: [preco(MUSE, { entradaPorMilhaoUSD: 0, saidaPorMilhaoUSD: 0 })],
    });
    assert.match(await motivo(), /zerado/, "“grátis” nunca libera sozinho");
    await liberarTudo();
    assert.match(
      await motivo({ limiteAgenteUSD: 0 }),
      /limite financeiro por tarefa/,
    );
    await liberarTudo({ orcamento: { servicosPagos: false } });
    assert.match(await motivo(), /servicos_pagos_desligados/);
    await liberarTudo({ orcamento: { limitePorTarefaUSD: 0 } });
    assert.match(await motivo(), /limite_por_tarefa/);
    await liberarTudo();
    assert.equal(await motivo(), "ok");
    const linhas = await admin.db.select().from(consumoServicos);
    assert.equal(linhas.length, 1, "só a última tentativa reservou");
    assert.equal(linhas[0].estado, "reservada");
    assert.equal(linhas[0].tarefaId, t);
  });

  test("teto por tarefa (global, atômico no PostgreSQL) e teto do agente", async () => {
    await liberarTudo({ orcamento: { limitePorTarefaUSD: 0.015 } });
    const t = await novaTarefa();
    const r1 = await autorizarChamadaExterna(pedidoBase(t));
    assert.ok(r1.ok);
    const r2 = await autorizarChamadaExterna(pedidoBase(t));
    assert.ok(!r2.ok && /limite_por_tarefa/.test(r2.motivo));
    // Outra tarefa tem o próprio teto.
    const t2 = await novaTarefa();
    const r3 = await autorizarChamadaExterna(pedidoBase(t2));
    assert.ok(r3.ok, r3.ok ? "" : r3.motivo);
    // Teto do agente menor que o global.
    await liberarTudo();
    const t3 = await novaTarefa();
    assert.ok(
      (
        await autorizarChamadaExterna(
          pedidoBase(t3, { limiteAgenteUSD: 0.015 }),
        )
      ).ok,
    );
    const r4 = await autorizarChamadaExterna(
      pedidoBase(t3, { limiteAgenteUSD: 0.015 }),
    );
    assert.ok(!r4.ok && /limite_do_agente/.test(r4.motivo));
  });
});

/** Gateway simulado (Responses API). Guarda os corpos enviados. */
function gatewaySimulado(resposta: unknown, status = 200) {
  const corpos: Record<string, unknown>[] = [];
  const cabecalhos: Record<string, string>[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    assert.equal(url, "https://ai-gateway.vercel.sh/v1/responses");
    corpos.push(JSON.parse(String(init.body)));
    cabecalhos.push(init.headers as Record<string, string>);
    return new Response(JSON.stringify(resposta), { status });
  }) as unknown as typeof fetch;
  return { buscar, corpos, cabecalhos };
}

const RESPOSTA_PROPOSTA = {
  id: "gen_01FICTICIO",
  model: MUSE,
  output: [
    {
      type: "message",
      content: [
        {
          type: "output_text",
          text: JSON.stringify({
            oferece: "sim",
            tipo: "distribuidor",
            nome_comercial: "Zeta",
          }),
        },
      ],
    },
  ],
  usage: { input_tokens: 1000, output_tokens: 50 },
};

describe("Modelo do agente pelo Vercel AI Gateway (simulado)", () => {
  beforeEach(zerar);
  const cfg = (o: Partial<AgenteIA> = {}): AgenteIA => ({
    ...AGENTE_IA_PADRAO,
    provedor: "vercel",
    modelo: MUSE,
    limitePorTarefaUSD: 0.25,
    ...o,
  });

  test("proposta estruturada, reserva conciliada pelo uso informado, envio mínimo e roteamento restrito", async () => {
    await liberarTudo();
    const t = await novaTarefa();
    const gw = gatewaySimulado(RESPOSTA_PROPOSTA);
    const avisos: string[] = [];
    const modelo = criarModeloDoAgente(
      cfg(),
      {
        tarefaId: t,
        usuarioId: dono,
        contextoId: nooo,
        agente: "pesquisa-fornecedores",
      },
      async (d) => {
        avisos.push(d);
      },
      { buscar: gw.buscar },
    );
    const r = await modelo({
      instrucoes: "Classifique a página.",
      entrada: "Zeta Embalagens. Contato: vendas@zeta.test, (19) 3000-1000.",
      esquema: { type: "object" },
    });
    assert.deepEqual(r.saida, {
      oferece: "sim",
      tipo: "distribuidor",
      nome_comercial: "Zeta",
    });
    assert.equal(r.provedor, "vercel");
    assert.equal(avisos.length, 0);
    const corpo = gw.corpos[0];
    assert.equal(corpo.model, MUSE);
    assert.equal(corpo.store, false);
    assert.deepEqual(corpo.providerOptions, { gateway: { only: ["meta"] } });
    assert.ok(
      !String(corpo.input).includes("vendas@zeta.test"),
      "e-mail mascarado",
    );
    assert.ok(
      !JSON.stringify(corpo).includes(CHAVE_GATEWAY),
      "credencial fora do corpo",
    );
    assert.equal(gw.cabecalhos[0].Authorization, `Bearer ${CHAVE_GATEWAY}`);
    const [c] = await admin.db.select().from(consumoServicos);
    assert.equal(c.estado, "sucesso");
    assert.equal(c.provedor, "vercel");
    assert.equal(c.modelo, MUSE);
    assert.equal(c.tarefaId, t);
    assert.equal(c.tokensEntrada, 1000);
    assert.equal(c.tokensSaida, 50);
    // 1000 × 0,10 + 50 × 0,50 por milhão
    assert.equal(Number(c.custoEstimado), 0.000125);
    assert.equal(
      (c.detalhe as { idExterno?: string }).idExterno,
      "gen_01FICTICIO",
    );
    assert.ok(!JSON.stringify(c).includes(CHAVE_GATEWAY));
  });

  test("bloqueado → Qwen local (alternativa), um aviso só, nenhuma chamada paga", async () => {
    const t = await novaTarefa(); // nada liberado
    const gw = gatewaySimulado(RESPOSTA_PROPOSTA);
    const avisos: string[] = [];
    let locais = 0;
    const modelo = criarModeloDoAgente(
      cfg(),
      {
        tarefaId: t,
        usuarioId: dono,
        contextoId: nooo,
        agente: "pesquisa-fornecedores",
      },
      async (d) => {
        avisos.push(d);
      },
      {
        buscar: gw.buscar,
        local: async () => {
          locais++;
          return { saida: { oferece: "incerto" }, modelo: "qwen3.5:2b", ms: 1 };
        },
      },
    );
    for (let i = 0; i < 2; i++)
      await modelo({ instrucoes: "i", entrada: "e", esquema: {} });
    assert.equal(gw.corpos.length, 0);
    assert.equal(locais, 2);
    assert.equal(avisos.length, 1);
    assert.match(avisos[0], /não autorizado/);
  });

  test("alternativa “nenhuma”: falha do provedor (HTTP 402) não vira outra chamada; reserva fica como falha", async () => {
    await liberarTudo();
    const t = await novaTarefa();
    const gw = gatewaySimulado({ error: "sem saldo" }, 402);
    let locais = 0;
    const modelo = criarModeloDoAgente(
      cfg({ alternativa: "nenhuma" }),
      {
        tarefaId: t,
        usuarioId: dono,
        contextoId: nooo,
        agente: "pesquisa-fornecedores",
      },
      async () => undefined,
      {
        buscar: gw.buscar,
        local: async () => {
          locais++;
          return { saida: null, modelo: "x", ms: 1 };
        },
      },
    );
    await assert.rejects(
      modelo({ instrucoes: "i", entrada: "e", esquema: {} }),
    );
    assert.equal(gw.corpos.length, 1, "uma tentativa só");
    assert.equal(locais, 0);
    const [c] = await admin.db.select().from(consumoServicos);
    assert.equal(c.estado, "falha");
  });
});

const RESPOSTA_WEB = {
  id: "resp_01",
  model: "gpt-6-luna",
  output: [
    {
      type: "web_search_call",
      action: {
        type: "search",
        query: "distribuidor embalagens Campinas",
        sources: [{ url: "https://zeta-embalagens.test/" }],
      },
    },
    {
      type: "message",
      content: [
        {
          type: "output_text",
          text: JSON.stringify({
            empresas: [
              { nome: "Zeta Embalagens", url: "https://zeta-embalagens.test/" },
              { nome: "Inventada", url: "https://inventada.test/" },
            ],
          }),
          annotations: [
            {
              type: "url_citation",
              url: "https://zeta-embalagens.test/",
              title: "Zeta",
            },
          ],
        },
      ],
    },
  ],
  usage: { input_tokens: 9000, output_tokens: 300 },
};

describe("OpenAI Web Search como ferramenta do agente (simulada)", () => {
  beforeEach(zerar);
  const verificar = async () => ({
    ok: true as const,
    permitido: true,
    categorias: [],
    injecao: [],
  });
  function central() {
    const consultas: string[] = [];
    const f: FerramentasAgente = {
      origem: "central simulada",
      async busca(consulta) {
        consultas.push(consulta);
        return {
          ok: true,
          motor: "serpapi/google",
          resultados: [],
          injecao: [],
          ms: 1,
        };
      },
      async pagina() {
        return { ok: false, erro: "simulado" };
      },
    };
    return { f, consultas };
  }
  const cfg: AgenteIA = {
    ...AGENTE_IA_PADRAO,
    pesquisa: "openai_web_search",
    rotaPesquisa: "vercel",
    modeloPesquisa: LUNA_GW,
    limitePorTarefaUSD: 0.25,
  };

  test("resultados ancorados nas fontes; consumo com buscas e citações; roteamento só OpenAI", async () => {
    await liberarTudo();
    const t = await novaTarefa();
    const gw = gatewaySimulado(RESPOSTA_WEB);
    const c = central();
    const avisos: string[] = [];
    const f = ferramentasComWebSearch(
      c.f,
      cfg,
      {
        tarefaId: t,
        usuarioId: dono,
        contextoId: nooo,
        agente: "pesquisa-fornecedores",
      },
      async (d) => {
        avisos.push(d);
      },
      { buscar: gw.buscar, verificar },
    );
    const r = await f.busca("distribuidores de embalagens Campinas SP", 8);
    assert.ok(r.ok);
    if (r.ok) {
      assert.deepEqual(
        r.resultados.map((x) => x.url),
        ["https://zeta-embalagens.test/"],
      );
      assert.match(r.motor, /openai\/web_search/);
    }
    assert.equal(c.consultas.length, 0, "a central não foi usada");
    const corpo = gw.corpos[0];
    assert.equal((corpo.tools as { type: string }[])[0].type, "web_search");
    assert.equal(corpo.max_tool_calls, 3);
    assert.deepEqual(corpo.providerOptions, { gateway: { only: ["openai"] } });
    const [linha] = await admin.db.select().from(consumoServicos);
    assert.equal(linha.estado, "sucesso");
    assert.equal(linha.mecanismo, "openai_web_search");
    assert.equal(linha.pesquisas, 1);
    // 9000 × 0,10 + 300 × 0,50 por milhão + 1 busca × US$ 0,01
    assert.ok(Math.abs(Number(linha.custoEstimado) - 0.01105) < 1e-9);
    const det = linha.detalhe as { descartados: { url: string }[] };
    assert.equal(det.descartados[0].url, "https://inventada.test/");
    assert.match(avisos.at(-1)!, /1 candidato\(s\) ancorado/);
    assert.match(f.origem, /OpenAI Web Search/);
  });

  test("sem preço da web search → central de pesquisa, sem chamada paga", async () => {
    await liberarTudo({
      precos: [preco(LUNA_GW, { pesquisaPorMilUSD: null })],
    });
    const t = await novaTarefa();
    const gw = gatewaySimulado(RESPOSTA_WEB);
    const c = central();
    const avisos: string[] = [];
    const f = ferramentasComWebSearch(
      c.f,
      cfg,
      {
        tarefaId: t,
        usuarioId: dono,
        contextoId: nooo,
        agente: "pesquisa-fornecedores",
      },
      async (d) => {
        avisos.push(d);
      },
      { buscar: gw.buscar, verificar },
    );
    const r = await f.busca("embalagens Campinas", 8);
    assert.ok(r.ok);
    assert.equal(gw.corpos.length, 0);
    assert.deepEqual(c.consultas, ["embalagens Campinas"]);
    assert.match(avisos[0], /preço da ferramenta de pesquisa/);
    assert.equal((await admin.db.select().from(consumoServicos)).length, 0);
  });

  test("EgressGuard bloqueia a consulta: nada sai, nem pela central", async () => {
    await liberarTudo();
    const t = await novaTarefa();
    const gw = gatewaySimulado(RESPOSTA_WEB);
    const c = central();
    const f = ferramentasComWebSearch(
      c.f,
      cfg,
      {
        tarefaId: t,
        usuarioId: dono,
        contextoId: nooo,
        agente: "pesquisa-fornecedores",
      },
      async () => undefined,
      {
        buscar: gw.buscar,
        verificar: async () => ({
          ok: true as const,
          permitido: false,
          categorias: ["credencial"],
          injecao: [],
        }),
      },
    );
    const r = await f.busca("consulta com segredo", 8);
    assert.ok(!r.ok);
    assert.equal(gw.corpos.length, 0);
    assert.equal(c.consultas.length, 0);
  });
});

describe("Configuração do agente persiste no núcleo", () => {
  test("salva e lê pela configuração 'agentes' (RLS: só o proprietário grava)", async () => {
    await salvarConfiguracao(
      dono,
      "agentes",
      { "pesquisa-fornecedores": { provedor: "vercel", modelo: MUSE } },
      app.db,
    );
    const [l] = await admin.db
      .select()
      .from(configuracoesPlataforma)
      .where(eq(configuracoesPlataforma.chave, "agentes"));
    const v = (l.valor as Record<string, AgenteIA>)["pesquisa-fornecedores"];
    assert.equal(v.provedor, "vercel");
    assert.equal(v.pesquisa, "central", "padrões preenchidos");
    assert.equal(v.limitePorTarefaUSD, 0);
  });
});
