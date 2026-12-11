// Inteligência híbrida dos agentes (2026-12-11): Responses API (OpenAI direta e Vercel AI Gateway),
// OpenAI Web Search, saldo e custo oficial do Gateway, preços e configurações. Só SIMULADORES:
// nenhuma chamada de rede real, nenhum crédito consumido.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { mapearMensagem } from "@/features/conversas/lib/mapear";
import { MODELOS_VERIFICADOS } from "@/features/motores/constants/modelos-verificados";
import { criarMotorCompativelOpenAI } from "@/features/motores/lib/cliente-compativel-openai";
import {
  chamarResponses,
  corpoResponses,
  custoResponses,
  lerResposta,
} from "@/features/motores/lib/cliente-responses";
import {
  consultarCreditosGateway,
  consultarGeracaoGateway,
} from "@/features/motores/lib/gateway-vercel";
import { ErroMotor } from "@/features/motores/types/motor";
import {
  candidatosAncorados,
  modeloPesquisaPadrao,
} from "@/features/pesquisa/lib/ancoragem-web-search";
import {
  AGENTE_IA_PADRAO,
  agenteIA,
  CONFIGURACOES,
  esquemaAgenteIA,
  esquemaPreco,
  lerValor,
} from "@/features/plataforma/constants/configuracoes";

/** Simulador de fetch que guarda o pedido e devolve a resposta dada. */
function simulador(status: number, corpo: unknown) {
  const pedidos: { url: string; init: RequestInit }[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    pedidos.push({ url, init });
    return new Response(JSON.stringify(corpo), { status });
  }) as unknown as typeof fetch;
  return { buscar, pedidos };
}

/** Resposta da Responses API no formato documentado (web_search_call + message com url_citation). */
const RESPOSTA_WEB = {
  id: "resp_ficticia",
  model: "gpt-6-luna",
  output: [
    {
      type: "web_search_call",
      id: "ws_1",
      status: "completed",
      action: {
        type: "search",
        query: "distribuidor embalagens Campinas",
        sources: [
          { type: "url", url: "https://zeta-embalagens.test/contato" },
          { type: "url", url: "https://diretorio.test/lista" },
        ],
      },
    },
    {
      type: "web_search_call",
      id: "ws_2",
      status: "completed",
      action: { type: "open_page" },
    },
    {
      type: "message",
      content: [
        {
          type: "output_text",
          text: JSON.stringify({
            empresas: [
              { nome: "Zeta Embalagens", url: "https://zeta-embalagens.test/" },
              { nome: "Inventada Ltda", url: "https://inventada.test/" },
              { nome: "Sem URL", url: "nao-e-url" },
            ],
          }),
          annotations: [
            {
              type: "url_citation",
              url: "https://theta-plasticos.test/",
              title: "Theta Plásticos",
              start_index: 0,
              end_index: 10,
            },
          ],
        },
      ],
    },
  ],
  usage: {
    input_tokens: 20_000,
    input_tokens_details: { cached_tokens: 5_000 },
    output_tokens: 800,
    output_tokens_details: { reasoning_tokens: 300 },
  },
};

describe("Responses API: pedido", () => {
  test("store=false, saída estruturada e web search com localização do Brasil", () => {
    const c = corpoResponses({
      urlBase: "https://api.openai.com",
      chave: "x",
      modelo: "gpt-6-luna",
      instrucoes: "i",
      entrada: "e",
      maxSaida: 500,
      maxChamadasFerramentas: 3,
      esquema: { nome: "f", schema: { type: "object" } },
      webSearch: {
        contexto: "low",
        cidade: "Campinas",
        regiao: "SP",
        obrigatoria: true,
      },
    }) as Record<string, unknown>;
    assert.equal(c.store, false);
    assert.equal(c.max_output_tokens, 500);
    assert.equal(c.max_tool_calls, 3);
    assert.equal(c.tool_choice, "required");
    assert.deepEqual(c.include, ["web_search_call.action.sources"]);
    const [ws] = c.tools as Record<string, unknown>[];
    assert.equal(ws.type, "web_search");
    assert.equal(ws.search_context_size, "low");
    assert.deepEqual(ws.user_location, {
      type: "approximate",
      country: "BR",
      timezone: "America/Sao_Paulo",
      city: "Campinas",
      region: "SP",
    });
    const fmt = (c.text as { format: Record<string, unknown> }).format;
    assert.equal(fmt.type, "json_schema");
    assert.equal(fmt.strict, false);
  });

  test("sem web search: nenhuma ferramenta nem include", () => {
    const c = corpoResponses({
      urlBase: "u",
      chave: "x",
      modelo: "meta/muse-ember-1.1",
      instrucoes: "i",
      entrada: "e",
      extras: { providerOptions: { gateway: { only: ["meta"] } } },
    }) as Record<string, unknown>;
    assert.equal(c.tools, undefined);
    assert.equal(c.include, undefined);
    // Gateway: só o provedor do criador; nunca a lista `models` (troca automática de modelo).
    assert.deepEqual(c.providerOptions, { gateway: { only: ["meta"] } });
    assert.equal("models" in c, false);
  });
});

describe("Responses API: leitura", () => {
  test("citações, fontes, buscas cobradas e uso com raciocínio", () => {
    const r = lerResposta(RESPOSTA_WEB, "gpt-6-luna", 10);
    assert.equal(r.id, "resp_ficticia");
    assert.equal(r.citacoes.length, 1);
    assert.equal(r.citacoes[0].url, "https://theta-plasticos.test/");
    assert.deepEqual(r.fontes, [
      "https://zeta-embalagens.test/contato",
      "https://diretorio.test/lista",
    ]);
    // open_page não é uma busca cobrada; search é.
    assert.equal(r.chamadasPesquisa, 1);
    assert.deepEqual(r.buscas[0].consultas, [
      "distribuidor embalagens Campinas",
    ]);
    assert.deepEqual(r.uso, {
      entrada: 20_000,
      saida: 800,
      cache: 5_000,
      raciocinio: 300,
    });
  });

  test("resposta fora do contrato → erro, nunca dado inventado", () => {
    assert.throws(
      () => lerResposta({ output: "x" }, "m", 1),
      (e: unknown) =>
        e instanceof ErroMotor && e.codigo === "resposta_invalida",
    );
  });

  test("sem uso informado → uso ausente (não zero)", () => {
    const r = lerResposta({ output: [] }, "m", 1);
    assert.equal(r.uso, undefined);
    assert.equal(custoResponses(r.uso, 0, precoLuna()), null);
  });
});

function precoLuna() {
  const m = MODELOS_VERIFICADOS.find((x) => x.chave === "luna")!;
  return {
    entradaPorMilhaoUSD: m.preco!.entrada,
    saidaPorMilhaoUSD: m.preco!.saida,
    cacheEntradaPorMilhaoUSD: m.preco!.cacheEntrada,
    pesquisaPorMilUSD: 10,
  };
}

describe("Custo", () => {
  test("cache com preço próprio, raciocínio NÃO somado de novo, buscas a US$ 10/1.000", () => {
    const r = lerResposta(RESPOSTA_WEB, "gpt-6-luna", 10);
    const custo = custoResponses(r.uso, r.chamadasPesquisa, precoLuna())!;
    // 15.000 × 0,10 + 5.000 × 0,01 + 800 × 0,50 (por milhão) + 1 busca × 0,01
    const esperado =
      (15_000 * 0.1 + 5_000 * 0.01 + 800 * 0.5) / 1_000_000 + 0.01;
    assert.ok(Math.abs(custo - esperado) < 1e-12);
  });
});

describe("Responses API: erros HTTP com simulador", () => {
  for (const [status, codigo] of [
    [401, "sem_credencial"],
    [402, "limite_atingido"],
    [429, "limite_atingido"],
    [500, "indisponivel"],
  ] as const)
    test(`HTTP ${status} → ${codigo}`, async () => {
      const s = simulador(status, { error: { message: "x" } });
      await assert.rejects(
        chamarResponses({
          urlBase: "https://ai-gateway.vercel.sh",
          chave: "chave-ficticia-123",
          modelo: "openai/gpt-6-luna",
          instrucoes: "i",
          entrada: "e",
          buscar: s.buscar,
        }),
        (e: unknown) => e instanceof ErroMotor && e.codigo === codigo,
      );
      assert.equal(
        s.pedidos[0].url,
        "https://ai-gateway.vercel.sh/v1/responses",
      );
      // A credencial só vai no cabeçalho; nunca no corpo.
      assert.ok(!String(s.pedidos[0].init.body).includes("chave-ficticia-123"));
    });

  test("sucesso pelo Gateway com simulador", async () => {
    const s = simulador(200, RESPOSTA_WEB);
    const r = await chamarResponses({
      urlBase: "https://ai-gateway.vercel.sh",
      chave: "chave-ficticia-123",
      modelo: "openai/gpt-6-luna",
      instrucoes: "i",
      entrada: "e",
      webSearch: { contexto: "low" },
      buscar: s.buscar,
    });
    assert.equal(r.chamadasPesquisa, 1);
    assert.equal(
      (s.pedidos[0].init.headers as Record<string, string>).Authorization,
      "Bearer chave-ficticia-123",
    );
  });
});

describe("OpenAI Web Search: ancoragem", () => {
  test("só URLs consultadas/citadas pela ferramenta viram candidatos; resumo do modelo não é evidência", () => {
    const r = lerResposta(RESPOSTA_WEB, "gpt-6-luna", 1);
    const c = candidatosAncorados(r, 10);
    assert.deepEqual(
      c.aceitos.map((x) => x.url),
      ["https://zeta-embalagens.test/", "https://theta-plasticos.test/"],
    );
    assert.ok(c.aceitos.every((x) => x.resumo === ""));
    assert.deepEqual(
      c.descartados.map((x) => x.motivo),
      ["URL fora das fontes consultadas pela ferramenta", "URL inválida"],
    );
  });

  test("texto não JSON → só as citações", () => {
    const r = lerResposta(
      {
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: "texto livre",
                annotations: [
                  { type: "url_citation", url: "https://a.test/", title: "A" },
                ],
              },
            ],
          },
        ],
      },
      "m",
      1,
    );
    assert.deepEqual(
      candidatosAncorados(r, 5).aceitos.map((x) => x.url),
      ["https://a.test/"],
    );
  });

  test("modelo padrão da pesquisa é o Luna em cada rota", () => {
    assert.equal(modeloPesquisaPadrao("openai"), "gpt-6-luna");
    assert.equal(modeloPesquisaPadrao("vercel"), "openai/gpt-6-luna");
  });
});

describe("Vercel AI Gateway: conta (simulador)", () => {
  test("saldo pelo /v1/credits", async () => {
    const s = simulador(200, {
      balance: "4.50",
      total_used: "0.50",
      token_pass: null,
    });
    const r = await consultarCreditosGateway("k", s.buscar);
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.conta.saldoUSD, 4.5);
      assert.equal(r.conta.tokenPass, null);
    }
    assert.equal(s.pedidos[0].url, "https://ai-gateway.vercel.sh/v1/credits");
  });

  test("credencial inválida e resposta fora do contrato", async () => {
    assert.deepEqual(
      await consultarCreditosGateway("k", simulador(401, {}).buscar),
      { ok: false, erro: "credencial_invalida" },
    );
    assert.deepEqual(
      await consultarCreditosGateway("k", simulador(200, { x: 1 }).buscar),
      { ok: false, erro: "resposta_invalida" },
    );
  });

  test("custo oficial de uma geração; id inválido nem é consultado", async () => {
    const s = simulador(200, {
      data: {
        id: "gen_01ABC",
        total_cost: 0.0012,
        provider_name: "openai",
        billable_web_search_calls: 2,
      },
    });
    const g = await consultarGeracaoGateway("k", "gen_01ABC", s.buscar);
    assert.deepEqual(g, {
      custoUSD: 0.0012,
      provedorFinal: "openai",
      modelo: null,
      pesquisasCobradas: 2,
    });
    assert.equal(await consultarGeracaoGateway("k", "resp_x", s.buscar), null);
    assert.equal(s.pedidos.length, 1);
  });
});

describe("Configurações: retrocompatibilidade e padrões seguros", () => {
  test("configuração de IA antiga (sem Vercel) continua válida, com Gateway desligado", () => {
    const antiga = {
      provedorPadrao: "ollama",
      modelos: { openai: "x", gemini: "", anthropic: "" },
      autorizados: { openai: true, gemini: false, anthropic: false },
      precos: [
        {
          provedor: "openai",
          modelo: "x",
          entradaPorMilhaoUSD: 1,
          saidaPorMilhaoUSD: 2,
          cacheEntradaPorMilhaoUSD: null,
          fonte: "https://developers.openai.com/api/docs/pricing",
          versao: "v1",
          atualizadoEm: "2026-12-01",
        },
      ],
      dadosPermitidos: ["publico", "geral"],
    };
    const v = lerValor("ia", antiga);
    assert.equal(v.modelos.openai, "x"); // não caiu no padrão
    assert.equal(v.modelos.vercel, "");
    assert.equal(v.autorizados.vercel, false);
    assert.equal(v.precos[0].modalidade, "consumo_pago");
    assert.equal(v.precos[0].validoAte, null);
    assert.equal(v.precos[0].pesquisaPorMilUSD, null);
  });

  test("orçamento antigo: limite por tarefa = 0 (nenhuma tarefa paga)", () => {
    const v = lerValor("orcamento", {
      servicosPagos: true,
      limiteDiarioUSD: 1,
      limiteMensalUSD: 1,
      limitePorSolicitacaoUSD: 0.1,
    });
    assert.equal(v.limitePorTarefaUSD, 0);
    assert.equal(CONFIGURACOES.orcamento.padrao.limitePorTarefaUSD, 0);
  });

  test("agente sem configuração → Qwen local + central, nada pago", () => {
    const a = agenteIA({}, "pesquisa-fornecedores");
    assert.deepEqual(a, AGENTE_IA_PADRAO);
    assert.equal(a.provedor, "ollama");
    assert.equal(a.pesquisa, "central");
    assert.equal(a.alternativa, "local");
    assert.equal(a.limitePorTarefaUSD, 0);
  });

  test("provedor inexistente para agente é recusado", () => {
    assert.equal(
      esquemaAgenteIA.safeParse({ provedor: "gemini" }).success,
      false,
    );
  });

  test("preço com promoção datada é aceito; modalidade desconhecida não", () => {
    const base = {
      provedor: "vercel",
      modelo: "meta/muse-ember-1.1",
      entradaPorMilhaoUSD: 0.07,
      saidaPorMilhaoUSD: 0.35,
      cacheEntradaPorMilhaoUSD: 0.002,
      fonte: "https://dev.meta.ai/products/meta-model-api",
      versao: "2026-12-11",
      atualizadoEm: "2026-12-11",
    };
    assert.ok(
      esquemaPreco.safeParse({
        ...base,
        modalidade: "credito_promocional",
        validoAte: "2026-12-15",
      }).success,
    );
    assert.equal(
      esquemaPreco.safeParse({ ...base, modalidade: "gratis" }).success,
      false,
    );
  });
});

describe("Catálogo verificado", () => {
  test("identificadores oficiais conferidos em 2026-12-11", () => {
    const id = (k: string) => MODELOS_VERIFICADOS.find((m) => m.chave === k)!;
    assert.equal(id("luna").ids.openai, "gpt-6-luna");
    assert.equal(id("luna").ids.vercel, "openai/gpt-6-luna");
    assert.equal(id("muse-ember").ids.vercel, "meta/muse-ember-1.1");
    assert.equal(id("kimi").ids.vercel, "moonshotai/kimi-k2.6");
    // Muse e Kimi não têm a ferramenta nativa da OpenAI.
    assert.equal(id("muse-ember").webSearchNativo, false);
    assert.equal(id("kimi").webSearchNativo, false);
  });
});

describe("modelo que respondeu × solicitado (2026-12-11)", () => {
  const base = {
    id: "00000000-0000-4000-8000-000000000001",
    conversaId: "00000000-0000-4000-8000-000000000002",
    papel: "assistente" as const,
    conteudo: "resposta fictícia",
    origem: "texto" as const,
    estado: "concluida" as const,
    criadoEm: new Date("2026-12-11T12:00:00Z"),
  };
  test("substituição mostra o solicitado e o motivo", () => {
    const m = mapearMensagem({
      ...base,
      metadados: {
        modelo: "qwen3.5:2b",
        provedor: "ollama",
        provedorSolicitado: "vercel",
        modeloSolicitado: "openai/gpt-6-luna",
        bloqueioProvedor: "orçamento: limite_diario",
      },
    } as never);
    assert.equal(m.modelo, "qwen3.5:2b");
    assert.deepEqual(m.substituicao, {
      solicitado: "openai/gpt-6-luna",
      motivo: "orçamento: limite_diario",
    });
  });
  test("sem bloqueio não há substituição", () => {
    const m = mapearMensagem({
      ...base,
      metadados: { modelo: "openai/gpt-6-luna", provedor: "vercel" },
    } as never);
    assert.equal(m.modelo, "openai/gpt-6-luna");
    assert.equal(m.substituicao, undefined);
  });
});

describe("erro original do provedor preservado (2026-12-11)", () => {
  test("HTTP, tipo, código e mensagem ficam no ErroMotor, com segredo mascarado", async () => {
    const chave = "sk-" + "f".repeat(30); // chave FICTÍCIA no corpo do simulador
    const motor = criarMotorCompativelOpenAI({
      id: "sim",
      nome: "Simulador",
      provedor: "vercel",
      modelo: "openai/modelo-ficticio",
      local: false,
      pago: true,
      capacidades: ["conversar", "fluxo"],
      urlBase: () => "https://simulador.invalid",
      buscar: (async () =>
        new Response(
          JSON.stringify({
            error: {
              message: `Parâmetro não aceito pelo modelo (${chave})`,
              type: "invalid_request_error",
              code: "unsupported_value",
            },
          }),
          { status: 400 },
        )) as typeof fetch,
    });
    await assert.rejects(
      async () => {
        for await (const _ of motor.conversarEmFluxo({
          mensagens: [{ papel: "usuario", conteudo: "oi" }],
          sinal: new AbortController().signal,
        }))
          void _;
      },
      (e: unknown) => {
        assert.ok(e instanceof ErroMotor);
        assert.equal(e.codigo, "indisponivel");
        assert.equal(e.detalhe?.status, 400);
        assert.equal(e.detalhe?.tipo, "invalid_request_error");
        assert.equal(e.detalhe?.codigo, "unsupported_value");
        assert.match(e.detalhe?.mensagem ?? "", /não aceito/);
        assert.ok(!(e.detalhe?.mensagem ?? "").includes(chave));
        return true;
      },
    );
  });
});
