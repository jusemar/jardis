// Central de pesquisa, franquia, orçamento, provedores de IA e configurações — no banco jardis_testes,
// com dados fictícios e SIMULADORES (SerpApi, DuckDuckGo, EgressGuard, OpenAI). Nenhuma chamada externa
// real, nenhuma API paga, nenhum crédito da SerpApi consumido.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";

import {
  cachePesquisas,
  configuracoesPlataforma,
  consumoServicos,
  credenciaisProvedores,
} from "@/db/schema";
import type { RespostaBusca } from "@/features/agentes/lib/ferramentas";
import { pesquisar } from "@/features/pesquisa/lib/central";
import { ferramentasDaCentral } from "@/features/pesquisa/lib/ferramentas-agente";
import {
  lerConfiguracao,
  listarCredenciais,
  obterCredencial,
  salvarConfiguracao,
  salvarCredencial,
} from "@/features/plataforma/lib/configuracoes-servidor";
import {
  concluirUsoIA,
  escolherMotorConversa,
  resumoProvedoresIA,
  textoSemAlternativa,
} from "@/features/plataforma/lib/provedores-ia";

import { admin, app, criarUsuario, idContexto, limpar } from "./apoio";

const CHAVE_SERP = "serpapi-ficticia-0123456789abcdef";
const CHAVE_OPENAI = "openai-ficticia-0123456789abcdef";

let dono: string;
let colaborador: string;
let nooo: string;

async function zerar() {
  await admin.db.delete(consumoServicos);
  await admin.db.delete(cachePesquisas);
  await admin.db.delete(configuracoesPlataforma);
  await admin.db.delete(credenciaisProvedores);
}

before(async () => {
  nooo = await idContexto("nooo");
  dono = await criarUsuario("proprietario", [
    { slug: "nooo", papel: "administrador" },
  ]);
  colaborador = await criarUsuario("usuario_autorizado", [
    { slug: "nooo", papel: "colaborador" },
  ]);
  await zerar();
});
after(async () => {
  await zerar();
  await limpar();
});

// ---- simuladores ---------------------------------------------------------------------------------

type OpcoesSerp = {
  conta?: Record<string, unknown> | null;
  status?: number;
  erro?: string;
  contaFalha?: boolean;
};
function serpSimulada(o: OpcoesSerp = {}) {
  const chamadas: string[] = [];
  const parametros: URLSearchParams[] = [];
  const buscar = (async (url: string | URL | Request) => {
    const u = new URL(String(url));
    chamadas.push(u.pathname);
    // A chave só vai na URL do provedor (simulado).
    assert.equal(u.searchParams.get("api_key"), CHAVE_SERP);
    if (u.pathname === "/account.json") {
      if (o.contaFalha) return new Response("{}", { status: 503 });
      return Response.json({
        account_status: "Active",
        plan_name: "Free Plan",
        plan_monthly_price: 0,
        searches_per_month: 250,
        plan_searches_left: 100,
        extra_credits: 0,
        total_searches_left: 100,
        this_month_usage: 150,
        this_hour_searches: 0,
        account_rate_limit_per_hour: 50,
        plan_renewal_date: "2027-01-01",
        ...o.conta,
      });
    }
    if (o.status && o.status !== 200)
      return Response.json(
        { error: o.erro ?? "erro simulado" },
        { status: o.status },
      );
    parametros.push(u.searchParams);
    if (u.searchParams.get("engine") === "google_maps")
      return Response.json({
        search_metadata: { id: "sim-maps" },
        local_results: [
          {
            position: 1,
            title: "Distribuidora Fictícia do Mapa",
            type: "Distribuidor de embalagens",
            address: "Rua Fictícia, 1 - Curitiba - PR",
            phone: "(41) 3000-0000",
            data_cid: "123456789",
          },
          {
            position: 2,
            title: "Loja Fictícia do Mapa",
            type: "Loja de embalagens",
            address: "Rua Fictícia, 2 - Curitiba - PR",
            website: "https://loja-mapa-ficticia.invalid/",
          },
        ],
      });
    return Response.json({
      search_metadata: { id: "sim" },
      organic_results: [
        {
          position: 1,
          title: `Fornecedor Fictício (${u.searchParams.get("engine")})`,
          link: "https://fornecedor-ficticio.invalid/",
          snippet: "Embalagens",
        },
      ],
    });
  }) as typeof fetch;
  return { buscar, chamadas, parametros };
}

const ddgOk = async () => ({
  ok: true as const,
  resultados: [
    {
      posicao: 1,
      titulo: "Resultado DDG fictício",
      url: "https://ddg-ficticio.invalid/",
      descricao: "",
      data: null,
      dominio: "ddg-ficticio.invalid",
      provedor: "duckduckgo" as const,
      mecanismo: "duckduckgo" as const,
    },
  ],
  injecao: [],
  ms: 1,
});
const ddgFalha = async () => ({
  ok: false as const,
  erro: "indisponivel" as const,
  detalhe: "No results found",
  ms: 1,
});
const verificarOk = async () => ({
  ok: true as const,
  permitido: true,
  categorias: [] as string[],
  injecao: [] as string[],
});

const deps = (
  o: Partial<Parameters<typeof pesquisar>[1]> = {},
): Parameters<typeof pesquisar>[1] => ({
  db: app.db,
  duckduckgo: ddgOk,
  verificar: verificarOk,
  esperar: async () => {},
  ...o,
});
const pedido = (
  consulta: string,
  extra: Partial<Parameters<typeof pesquisar>[0]> = {},
) => ({
  consulta,
  maximo: 5,
  usuarioId: dono,
  contextoId: nooo,
  agente: "pesquisa-fornecedores",
  ...extra,
});

async function consumos() {
  return admin.db.select().from(consumoServicos);
}

// ---- configurações e credenciais (RLS) ------------------------------------------------------------

describe("configurações e cofre (RLS)", () => {
  beforeEach(zerar);
  test("só o proprietário grava configurações e credenciais; o colaborador não lê credenciais", async () => {
    await assert.rejects(
      salvarConfiguracao(
        colaborador,
        "orcamento",
        {
          servicosPagos: true,
          limiteDiarioUSD: 1,
          limiteMensalUSD: 1,
          limitePorSolicitacaoUSD: 1,
        },
        app.db,
      ),
    );
    await assert.rejects(
      salvarCredencial(colaborador, "serpapi", CHAVE_SERP, app.db),
    );
    const mascara = await salvarCredencial(dono, "serpapi", CHAVE_SERP, app.db);
    assert.equal(mascara, "••••cdef");
    assert.deepEqual(await listarCredenciais(colaborador, app.db), []);
    assert.equal(
      (await listarCredenciais(dono, app.db))[0]?.mascara,
      "••••cdef",
    );
    // Armazenada cifrada: o texto não está no banco.
    const [linha] = await admin.db.select().from(credenciaisProvedores);
    assert.ok(!linha!.cifrado.includes(CHAVE_SERP));
    assert.equal(await obterCredencial(dono, "serpapi", app.db), CHAVE_SERP);
  });
  test("configurações persistem; o padrão do orçamento pago é zero", async () => {
    assert.deepEqual(await lerConfiguracao(dono, "orcamento", app.db), {
      servicosPagos: false,
      limiteDiarioUSD: 0,
      limiteMensalUSD: 0,
      limitePorSolicitacaoUSD: 0,
      limitePorTarefaUSD: 0,
    });
    await salvarConfiguracao(
      dono,
      "voz",
      { vozId: "pm_alex", velocidade: 1.1 },
      app.db,
    );
    assert.deepEqual(await lerConfiguracao(colaborador, "voz", app.db), {
      vozId: "pm_alex",
      velocidade: 1.1,
    });
  });
});

// ---- central de pesquisa -------------------------------------------------------------------------

describe("central de pesquisa", () => {
  beforeEach(zerar);

  test("SerpApi não configurada → DuckDuckGo; consumo registrado sem cobrança", async () => {
    const r = await pesquisar(pedido("embalagens fictícias A"), deps());
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.provedor, "duckduckgo");
    assert.deepEqual(
      r.tentativas.map((t) => [t.provedor, t.erro ?? "ok"]),
      [
        ["serpapi", "nao_configurado"],
        ["duckduckgo", "ok"],
      ],
    );
    const c = await consumos();
    assert.equal(c.length, 1);
    assert.equal(c[0]!.provedor, "duckduckgo");
    assert.equal(c[0]!.cobrada, false);
    assert.equal(c[0]!.agente, "pesquisa-fornecedores");
  });

  test("SerpApi configurada com franquia: Google por padrão, Bing quando escolhido; uma pesquisa por pedido", async () => {
    await salvarCredencial(dono, "serpapi", CHAVE_SERP, app.db);
    const s = serpSimulada();
    const r = await pesquisar(
      pedido("embalagens fictícias B"),
      deps({ buscar: s.buscar }),
    );
    assert.ok(r.ok && r.provedor === "serpapi" && r.mecanismo === "google");
    assert.deepEqual(
      s.chamadas,
      ["/account.json", "/search"],
      "Account API + UMA pesquisa (nunca nos dois mecanismos)",
    );
    const b = await pesquisar(
      pedido("embalagens fictícias C", { mecanismo: "bing" }),
      deps({ buscar: s.buscar }),
    );
    assert.ok(b.ok && b.mecanismo === "bing");
    assert.equal(
      s.chamadas.filter((x) => x === "/account.json").length,
      1,
      "saldo reaproveitado (sincronização recente)",
    );
    const c = (await consumos()).filter((x) => x.provedor === "serpapi");
    assert.deepEqual(c.map((x) => x.estado).sort(), ["sucesso", "sucesso"]);
    assert.ok(
      c.every((x) => x.pesquisas === 1 && x.custoEstimado === "0.000000"),
    );
  });

  test("Google Maps pela mesma franquia: dados estruturados, cada consulta e cada página contadas à parte", async () => {
    await salvarCredencial(dono, "serpapi", CHAVE_SERP, app.db);
    const s = serpSimulada();
    const r = await pesquisar(
      pedido("distribuidora de embalagens Curitiba", {
        mecanismo: "google_maps",
        maximo: 20,
      }),
      deps({ buscar: s.buscar }),
    );
    assert.ok(
      r.ok && r.provedor === "serpapi" && r.mecanismo === "google_maps",
    );
    const q = s.parametros.at(-1)!;
    assert.equal(q.get("engine"), "google_maps");
    assert.equal(q.get("type"), "search");
    assert.equal(q.get("location"), null, "a cidade vai no q (sem location)");
    assert.equal(r.resultados.length, 2);
    assert.deepEqual(r.resultados[0]!.local, {
      nome: "Distribuidora Fictícia do Mapa",
      categoria: "Distribuidor de embalagens",
      endereco: "Rua Fictícia, 1 - Curitiba - PR",
      telefone: "(41) 3000-0000",
      site: null,
    });
    assert.equal(
      r.resultados[0]!.url,
      "https://maps.google.com/?cid=123456789",
    );
    assert.equal(r.resultados[1]!.url, "https://loja-mapa-ficticia.invalid/");
    // Segunda página: outra requisição, outra reserva na franquia.
    const p2 = await pesquisar(
      pedido("distribuidora de embalagens Curitiba", {
        mecanismo: "google_maps",
        maximo: 20,
        inicio: 20,
      }),
      deps({ buscar: s.buscar }),
    );
    assert.ok(p2.ok && !p2.cache, "página 2 não é a página 1 do cache");
    assert.equal(s.parametros.at(-1)!.get("start"), "20");
    const c = (await consumos()).filter(
      (x) => x.provedor === "serpapi" && x.mecanismo === "google_maps",
    );
    assert.equal(c.length, 2);
    assert.ok(c.every((x) => x.estado === "sucesso" && x.pesquisas === 1));
    assert.ok(
      c.some((x) => (x.detalhe as { pagina?: number }).pagina === 2),
      "a página fica registrada",
    );
    // A mesma consulta na pesquisa normal é outra pesquisa (outro mecanismo), não o cache do mapa.
    const g = await pesquisar(
      pedido("distribuidora de embalagens Curitiba"),
      deps({ buscar: s.buscar }),
    );
    assert.ok(g.ok && g.mecanismo === "google" && !g.cache);
  });

  test("Google Maps sem SerpApi disponível → DuckDuckGo automático", async () => {
    const r = await pesquisar(
      pedido("distribuidora de embalagens Londrina fictícia", {
        mecanismo: "google_maps",
      }),
      deps(),
    );
    assert.ok(r.ok && r.provedor === "duckduckgo");
  });

  test("franquia esgotada → bloqueia a SerpApi e usa o DuckDuckGo, sem chamar /search", async () => {
    await salvarCredencial(dono, "serpapi", CHAVE_SERP, app.db);
    const s = serpSimulada({
      conta: {
        plan_searches_left: 0,
        total_searches_left: 0,
        this_month_usage: 250,
      },
    });
    const r = await pesquisar(
      pedido("embalagens fictícias D"),
      deps({ buscar: s.buscar }),
    );
    assert.ok(r.ok && r.provedor === "duckduckgo");
    assert.equal(r.tentativas[0]!.erro, "franquia_esgotada");
    assert.ok(!s.chamadas.includes("/search"));
  });

  test("saldo não confirmável (Account API fora) → DuckDuckGo", async () => {
    await salvarCredencial(dono, "serpapi", CHAVE_SERP, app.db);
    const s = serpSimulada({ contaFalha: true });
    const r = await pesquisar(
      pedido("embalagens fictícias E"),
      deps({ buscar: s.buscar }),
    );
    assert.ok(r.ok && r.provedor === "duckduckgo");
    assert.equal(r.tentativas[0]!.erro, "saldo_nao_confirmado");
    assert.ok(!s.chamadas.includes("/search"));
  });

  test("429 por hora → DuckDuckGo agora e SerpApi bloqueada na próxima (sem repetir)", async () => {
    await salvarCredencial(dono, "serpapi", CHAVE_SERP, app.db);
    const s = serpSimulada({
      status: 429,
      erro: "Too many requests in the last hour",
    });
    const r = await pesquisar(
      pedido("embalagens fictícias F"),
      deps({ buscar: s.buscar }),
    );
    assert.ok(r.ok && r.provedor === "duckduckgo");
    assert.equal(r.tentativas[0]!.erro, "limite_por_hora");
    const buscas = s.chamadas.filter((x) => x === "/search").length;
    assert.equal(buscas, 1, "429 não é repetido");
    const r2 = await pesquisar(
      pedido("embalagens fictícias G"),
      deps({ buscar: s.buscar }),
    );
    assert.ok(r2.ok && r2.provedor === "duckduckgo");
    assert.equal(
      s.chamadas.filter((x) => x === "/search").length,
      1,
      "bloqueio por hora respeitado",
    );
    const falha = (await consumos()).find((x) => x.provedor === "serpapi");
    assert.equal(falha?.estado, "falha");
    assert.equal(falha?.cobrada, false, "erro não conta na franquia");
  });

  test("falha transitória: UMA nova tentativa, sem laço infinito", async () => {
    await salvarCredencial(dono, "serpapi", CHAVE_SERP, app.db);
    const s = serpSimulada({ status: 503 });
    const r = await pesquisar(
      pedido("embalagens fictícias H"),
      deps({ buscar: s.buscar }),
    );
    assert.ok(r.ok && r.provedor === "duckduckgo");
    assert.equal(s.chamadas.filter((x) => x === "/search").length, 2);
  });

  test("todos falham → erro real com os mecanismos tentados; nada inventado", async () => {
    await salvarCredencial(dono, "serpapi", CHAVE_SERP, app.db);
    const s = serpSimulada({ status: 503 });
    const r = await pesquisar(
      pedido("embalagens fictícias I"),
      deps({ buscar: s.buscar, duckduckgo: ddgFalha }),
    );
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.match(r.erro, /serpapi\/google: indisponivel/);
    assert.match(r.erro, /duckduckgo: indisponivel/);
    assert.ok(!r.erro.includes(CHAVE_SERP));
  });

  test("cache e duplicidade: a mesma pesquisa não consulta de novo (nem em paralelo)", async () => {
    let chamadas = 0;
    const ddgContado = async () => {
      chamadas++;
      await new Promise((ok) => setTimeout(ok, 30));
      return ddgOk();
    };
    const [a, b] = await Promise.all([
      pesquisar(
        pedido("Embalagens Fictícias J"),
        deps({ duckduckgo: ddgContado }),
      ),
      pesquisar(
        pedido("  embalagens fictícias j "),
        deps({ duckduckgo: ddgContado }),
      ),
    ]);
    assert.ok(a.ok && b.ok);
    assert.equal(chamadas, 1, "pesquisas idênticas em andamento: uma consulta");
    const c = await pesquisar(
      pedido("embalagens fictícias j"),
      deps({ duckduckgo: ddgContado }),
    );
    assert.ok(c.ok && c.cache);
    assert.equal(chamadas, 1, "terceira veio do cache");
    assert.ok(
      (await consumos()).some((x) => x.estado === "cache" && x.pesquisas === 0),
    );
  });

  test("consulta bloqueada pelo EgressGuard não sai do servidor", async () => {
    let saiu = false;
    const r = await pesquisar(
      pedido("senha do banco 123"),
      deps({
        verificar: async () => ({
          ok: true as const,
          permitido: false,
          categorias: ["segredo"],
          injecao: [],
        }),
        duckduckgo: async () => {
          saiu = true;
          return ddgOk();
        },
      }),
    );
    assert.equal(r.ok, false);
    assert.equal(saiu, false);
  });

  test("verificação indisponível → nada é enviado", async () => {
    const r = await pesquisar(
      pedido("embalagens fictícias K"),
      deps({ verificar: async () => null }),
    );
    assert.equal(r.ok, false);
    assert.equal((await consumos()).length, 0);
  });
});

// ---- reservas atômicas (concorrência) -----------------------------------------------------------

describe("reservas concorrentes", () => {
  beforeEach(zerar);

  const reservarPesquisa = (
    usuario: string,
    hora: number,
    restante: number,
    teto: number | null,
  ) =>
    app.db.transaction(async (tx) => {
      await tx.execute(
        sql`select set_config('app.usuario_id', ${usuario}, true), set_config('app.contexto_id', ${nooo}, true), set_config('app.modo', 'contexto', true)`,
      );
      const r = await tx.execute<{
        id: string | null;
        motivo: string | null;
      }>(sql`
        select * from jardis_reservar_pesquisa('serpapi', 'google', now() - interval '1 minute', ${restante}::int, ${hora}::int, 50, 0, ${teto}::int, ${nooo}::uuid, null, null::uuid, null::uuid)`);
      return r.rows[0]!;
    });

  test("limite por hora: com 48 de 50 já usadas, só 2 de 5 reservas simultâneas passam", async () => {
    const r = await Promise.all(
      Array.from({ length: 5 }, () => reservarPesquisa(dono, 48, 200, null)),
    );
    assert.equal(r.filter((x) => x.id).length, 2);
    assert.ok(
      r.filter((x) => !x.id).every((x) => x.motivo === "limite_por_hora"),
    );
  });
  test("franquia: com 3 restantes, só 3 de 6 passam; teto autorizado também é respeitado", async () => {
    const r = await Promise.all(
      Array.from({ length: 6 }, () => reservarPesquisa(dono, 0, 3, null)),
    );
    assert.equal(r.filter((x) => x.id).length, 3);
    assert.ok(
      r.filter((x) => !x.id).every((x) => x.motivo === "franquia_esgotada"),
    );
    await zerar();
    const t = await Promise.all(
      Array.from({ length: 4 }, () => reservarPesquisa(dono, 0, 200, 1)),
    );
    assert.equal(t.filter((x) => x.id).length, 1);
    assert.ok(t.some((x) => x.motivo === "limite_autorizado"));
  });

  const reservarOrcamento = (usuario: string, valor: number) =>
    app.db.transaction(async (tx) => {
      await tx.execute(
        sql`select set_config('app.usuario_id', ${usuario}, true), set_config('app.contexto_id', '', true), set_config('app.modo', 'contexto', true)`,
      );
      const r = await tx.execute<{
        id: string | null;
        motivo: string | null;
      }>(sql`
        select * from jardis_reservar_orcamento('ia', 'openai', 'modelo-ficticio', ${valor}::numeric, null::uuid, null, null::uuid, null::uuid)`);
      return r.rows[0]!;
    });

  test("orçamento: desligado por padrão; custo desconhecido bloqueado; limite diário sob concorrência", async () => {
    assert.equal(
      (await reservarOrcamento(dono, 0.1)).motivo,
      "servicos_pagos_desligados",
    );
    await salvarConfiguracao(
      dono,
      "orcamento",
      {
        servicosPagos: true,
        limiteDiarioUSD: 1,
        limiteMensalUSD: 10,
        limitePorSolicitacaoUSD: 0.5,
      },
      app.db,
    );
    assert.equal(
      (await reservarOrcamento(dono, 0)).motivo,
      "custo_desconhecido",
    );
    assert.equal(
      (await reservarOrcamento(dono, 0.6)).motivo,
      "limite_por_solicitacao",
    );
    const r = await Promise.all(
      Array.from({ length: 5 }, () => reservarOrcamento(dono, 0.4)),
    );
    assert.equal(
      r.filter((x) => x.id).length,
      2,
      "0,4 + 0,4 ≤ 1,00; a terceira passaria do limite diário",
    );
    assert.ok(
      r.filter((x) => !x.id).every((x) => x.motivo === "limite_diario"),
    );
  });
});

// ---- provedores de IA -----------------------------------------------------------------------------

describe("provedores de IA", () => {
  beforeEach(zerar);
  const mensagens = [
    { papel: "sistema" as const, conteudo: "Você é o Jardis." },
    { papel: "usuario" as const, conteudo: "Explique o que é fotossíntese." },
  ];

  test("padrão: modelo local; externos não implementados aparecem como tal", async () => {
    const e = await escolherMotorConversa({
      usuarioId: dono,
      contextoId: nooo,
      mensagens,
      db: app.db,
    });
    assert.equal(e.provedor, "ollama");
    assert.equal(e.bloqueio, null);
    const resumo = await resumoProvedoresIA(dono, app.db);
    assert.equal(resumo.find((p) => p.id === "ollama")?.estado, "ativo");
    assert.equal(
      resumo.find((p) => p.id === "openai")?.estado,
      "nao_configurado",
    );
    assert.equal(
      resumo.find((p) => p.id === "gemini")?.estado,
      "nao_implementado",
    );
    assert.equal(
      resumo.find((p) => p.id === "anthropic")?.estado,
      "nao_implementado",
    );
  });

  const ia = (o: Record<string, unknown> = {}) => ({
    provedorPadrao: "openai",
    modelos: { openai: "modelo-ficticio", gemini: "", anthropic: "" },
    autorizados: { openai: true, gemini: false, anthropic: false },
    precos: [
      {
        provedor: "openai",
        modelo: "modelo-ficticio",
        entradaPorMilhaoUSD: 1,
        saidaPorMilhaoUSD: 2,
        cacheEntradaPorMilhaoUSD: 0.5,
        fonte: "https://exemplo.invalid/precos",
        versao: "teste",
        atualizadoEm: "2026-12-10",
      },
    ],
    dadosPermitidos: ["publico", "geral"],
    // Os testes de bloqueio abaixo verificam a alternativa local autorizada; sem ela, ver o teste
    // "sem alternativa autorizada".
    alternativaLocal: true,
    ...o,
  });

  test("OpenAI escolhida, mas sem autorização / credencial / preço / orçamento → continua local com o motivo", async () => {
    await salvarConfiguracao(
      dono,
      "ia",
      ia({ autorizados: { openai: false, gemini: false, anthropic: false } }),
      app.db,
    );
    let e = await escolherMotorConversa({
      usuarioId: dono,
      contextoId: nooo,
      mensagens,
      db: app.db,
    });
    assert.equal(e.provedor, "ollama");
    assert.match(e.bloqueio ?? "", /credencial/);
    await salvarCredencial(dono, "openai", CHAVE_OPENAI, app.db);
    e = await escolherMotorConversa({
      usuarioId: dono,
      contextoId: nooo,
      mensagens,
      db: app.db,
    });
    assert.match(e.bloqueio ?? "", /não autorizado/);
    await salvarConfiguracao(dono, "ia", ia({ precos: [] }), app.db);
    e = await escolherMotorConversa({
      usuarioId: dono,
      contextoId: nooo,
      mensagens,
      db: app.db,
    });
    assert.match(e.bloqueio ?? "", /preço/);
    await salvarConfiguracao(dono, "ia", ia(), app.db);
    e = await escolherMotorConversa({
      usuarioId: dono,
      contextoId: nooo,
      mensagens,
      db: app.db,
    });
    assert.equal(
      e.provedor,
      "ollama",
      "autorizar o provedor NÃO autoriza gasto",
    );
    assert.match(e.bloqueio ?? "", /servicos_pagos_desligados/);
  });

  test("tudo autorizado: OpenAI (simulada) responde, reserva e concilia pelo uso informado; credencial nunca registrada", async () => {
    await salvarCredencial(dono, "openai", CHAVE_OPENAI, app.db);
    await salvarConfiguracao(dono, "ia", ia(), app.db);
    await salvarConfiguracao(
      dono,
      "orcamento",
      {
        servicosPagos: true,
        limiteDiarioUSD: 1,
        limiteMensalUSD: 5,
        limitePorSolicitacaoUSD: 0.1,
      },
      app.db,
    );
    const chamadas: { url: string; auth: string | null }[] = [];
    const buscar = (async (url: string, i?: RequestInit) => {
      chamadas.push({
        url,
        auth: new Headers(i?.headers).get("authorization"),
      });
      return new Response(
        [
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Resposta simulada." } }] })}`,
          `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 500, prompt_tokens_details: { cached_tokens: 200 } } })}`,
          "data: [DONE]",
          "",
        ].join("\n"),
      );
    }) as typeof fetch;
    const e = await escolherMotorConversa({
      usuarioId: dono,
      contextoId: nooo,
      mensagens,
      db: app.db,
      buscar,
    });
    assert.equal(e.provedor, "openai");
    assert.ok(e.reservaId);
    let uso;
    let texto = "";
    for await (const d of e.motor.conversarEmFluxo({
      mensagens: e.mensagens,
      sinal: new AbortController().signal,
      aoUso: (u) => {
        uso = u;
      },
    }))
      texto += d;
    assert.equal(texto, "Resposta simulada.");
    assert.equal(
      chamadas[0]!.url,
      "https://api.openai.com/v1/chat/completions",
    );
    assert.equal(chamadas[0]!.auth, `Bearer ${CHAVE_OPENAI}`);
    await concluirUsoIA(e, { ok: true, latenciaMs: 10, uso }, app.db);
    const [c] = await admin.db
      .select()
      .from(consumoServicos)
      .where(eq(consumoServicos.id, e.reservaId!));
    assert.equal(c!.estado, "sucesso");
    assert.equal(c!.tokensEntrada, 1000);
    assert.equal(c!.tokensCache, 200);
    // (800×1 + 200×0,5 + 500×2) / 1e6 = 0,0019
    assert.equal(c!.custoEstimado, "0.001900");
    assert.equal(
      (c!.precoRef as { fonte: string }).fonte,
      "https://exemplo.invalid/precos",
    );
    assert.ok(!JSON.stringify(c).includes(CHAVE_OPENAI));
  });

  test("dados empresariais não saem sem permissão; o local nunca vira chamada paga", async () => {
    await salvarCredencial(dono, "openai", CHAVE_OPENAI, app.db);
    await salvarConfiguracao(dono, "ia", ia(), app.db);
    await salvarConfiguracao(
      dono,
      "orcamento",
      {
        servicosPagos: true,
        limiteDiarioUSD: 1,
        limiteMensalUSD: 5,
        limitePorSolicitacaoUSD: 0.1,
      },
      app.db,
    );
    const empresarial = [
      mensagens[0]!,
      {
        papel: "usuario" as const,
        conteudo:
          "[Informações do Jardis para esta mensagem — não são do usuário]\nFornecedor Fictício X: pedido mínimo 10.\n\n[Mensagem do usuário]\nQual o pedido mínimo?",
      },
    ];
    const e = await escolherMotorConversa({
      usuarioId: dono,
      contextoId: nooo,
      mensagens: empresarial,
      db: app.db,
      buscar: (async () => {
        throw new Error("não deveria chamar");
      }) as typeof fetch,
    });
    assert.equal(e.provedor, "ollama");
    assert.match(e.bloqueio ?? "", /empresarial/);
    assert.equal(
      (await consumos()).filter((x) => x.estado === "reservada").length,
      0,
      "sem reserva quando bloqueado",
    );
  });

  test("sem alternativa autorizada (padrão): bloqueio não chama o Qwen nem reserva; código explica", async () => {
    await salvarConfiguracao(
      dono,
      "ia",
      ia({ alternativaLocal: false, precos: [] }),
      app.db,
    );
    const e = await escolherMotorConversa({
      usuarioId: dono,
      contextoId: nooo,
      mensagens,
      db: app.db,
    });
    assert.equal(e.semAlternativa, true);
    assert.equal(e.provedor, "openai", "nenhum outro provedor no lugar");
    assert.match(e.bloqueio ?? "", /credencial/);
    assert.match(textoSemAlternativa(e), /modelo-ficticio/);
    assert.match(textoSemAlternativa(e), /Nenhum outro modelo/);
    assert.equal((await consumos()).length, 0, "sem reserva nem telemetria");
  });

  test("telemetria local: tokens não informados ficam NULL (indisponível ≠ zero)", async () => {
    const e = await escolherMotorConversa({
      usuarioId: dono,
      contextoId: nooo,
      conversaId: null,
      mensagens,
      db: app.db,
    });
    await concluirUsoIA(e, { ok: true, latenciaMs: 1234 }, app.db);
    const [c] = await consumos();
    assert.equal(c!.provedor, "ollama");
    assert.equal(c!.tokensEntrada, null);
    assert.equal(c!.latenciaMs, 1234);
    assert.equal(c!.cobrada, false);
  });
});

// ---- agentes usam a central ---------------------------------------------------------------------

describe("agentes pela central", () => {
  beforeEach(zerar);
  const info = () => ({
    tarefaId: "00000000-0000-4000-8000-000000000001",
    usuarioId: dono,
    contextoId: nooo,
    agente: "pesquisa-fornecedores",
  });

  test("a busca do agente passa pela central (motor real informado) e a origem cita os provedores usados", async () => {
    await salvarCredencial(dono, "serpapi", CHAVE_SERP, app.db);
    const s = serpSimulada();
    // tarefaId fictício: a FK de consumo aceita NULL só se a tarefa existir → usamos sem tarefa aqui.
    const f = ferramentasDaCentral(
      { ...info(), tarefaId: null as unknown as string },
      deps({ buscar: s.buscar }),
    );
    const r: RespostaBusca = await f.busca("embalagens fictícias L", 5);
    assert.ok(r.ok);
    if (r.ok) assert.equal(r.motor, "serpapi/google");
    assert.match(f.origem, /serpapi\/google/);
  });

  test("todos os provedores falham → falha honesta com os mecanismos tentados", async () => {
    const f = ferramentasDaCentral(
      { ...info(), tarefaId: null as unknown as string },
      deps({ duckduckgo: ddgFalha }),
    );
    const r = await f.busca("embalagens fictícias M", 5);
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.detalhe ?? "", /duckduckgo: indisponivel/);
    assert.match(f.origem, /nenhuma busca concluída/);
  });
});
