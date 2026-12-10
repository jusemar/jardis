// Central de pesquisa, provedores, cofre e voz: módulos PUROS com SIMULADORES.
// Nenhuma chamada de rede real, nenhuma API paga, nenhum crédito da SerpApi consumido.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, test } from "node:test";

import { AFIRMACAO_DE_MEMORIA } from "@/features/conversas/lib/higiene-resposta";
import { criarMotorCompativelOpenAI } from "@/features/motores/lib/cliente-compativel-openai";
import type { UsoTokens } from "@/features/motores/types/motor";
import {
  avaliarConta,
  classificarErroSerpApi,
  consultarContaSerpApi,
  type ContaSerpApi,
  parametrosSerpApi,
  pesquisarSerpApi,
} from "@/features/pesquisa/lib/serpapi";
import {
  CONFIGURACOES,
  lerValor,
  VOZ_PADRAO,
} from "@/features/plataforma/constants/configuracoes";
import {
  cifrarCom,
  decifrarCom,
  mascarar,
  semSegredos,
} from "@/features/plataforma/lib/cifra";
import {
  perguntaSobreProvedor,
  textoSobreProvedor,
} from "@/features/plataforma/lib/pergunta-provedor";
import {
  dicaDeVocabulario,
  vozDoArquivo,
} from "@/features/voz/lib/vozes-texto";

const CHAVE_FICTICIA = "chave-ficticia-de-teste-0000000000000000";

function simulador(
  status: number,
  corpo: unknown,
  registro: string[] = [],
): typeof fetch {
  return (async (url: string | URL | Request) => {
    registro.push(String(url));
    return new Response(JSON.stringify(corpo), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

const ORGANICOS = {
  search_metadata: { id: "sim-1", status: "Success" },
  organic_results: [
    {
      position: 1,
      title: "Distribuidora Fictícia",
      link: "https://exemplo.invalid/a",
      snippet: "Atacado de embalagens",
    },
    { position: 2, title: "Sem link" },
    { position: 3, title: "Link inválido", link: "javascript:alert(1)" },
    {
      position: 4,
      title: "Outra fictícia",
      link: "https://www.outra.invalid/b?x=1",
      snippet: "Fornecedor",
      date: "3 dias atrás",
    },
  ],
};

describe("cofre de credenciais", () => {
  const chave = randomBytes(32).toString("hex");
  test("cifra e decifra; o pacote não contém o texto", () => {
    const pacote = cifrarCom(chave, "serpapi", CHAVE_FICTICIA);
    assert.ok(!pacote.includes(CHAVE_FICTICIA));
    assert.equal(decifrarCom(chave, "serpapi", pacote), CHAVE_FICTICIA);
  });
  test("pacote de um provedor não serve para outro (AAD)", () => {
    const pacote = cifrarCom(chave, "serpapi", CHAVE_FICTICIA);
    assert.throws(() => decifrarCom(chave, "openai", pacote));
  });
  test("outra chave do cofre não decifra", () => {
    const pacote = cifrarCom(chave, "serpapi", CHAVE_FICTICIA);
    assert.throws(() =>
      decifrarCom(randomBytes(32).toString("hex"), "serpapi", pacote),
    );
  });
  test("máscara mostra só o final", () => {
    assert.equal(mascarar(CHAVE_FICTICIA), "••••0000");
    assert.equal(mascarar("curta"), "••••");
  });
  test("semSegredos remove a chave de mensagens", () => {
    assert.ok(
      !semSegredos(`falhou com ${CHAVE_FICTICIA}`, [CHAVE_FICTICIA]).includes(
        CHAVE_FICTICIA,
      ),
    );
  });
});

describe("SerpApi (simulador)", () => {
  test("Google: pt-BR, Brasil, google.com.br; local opcional", () => {
    const q = parametrosSerpApi(
      { consulta: "embalagens", maximo: 5, mecanismo: "google" },
      "k",
      "Sao Paulo,State of Sao Paulo,Brazil",
    );
    assert.equal(q.get("engine"), "google");
    assert.equal(q.get("gl"), "br");
    assert.equal(q.get("hl"), "pt-br");
    assert.equal(q.get("google_domain"), "google.com.br");
    assert.equal(q.get("location"), "Sao Paulo,State of Sao Paulo,Brazil");
  });
  test("Bing: mkt pt-BR, sem cc", () => {
    const q = parametrosSerpApi(
      { consulta: "x", maximo: 5, mecanismo: "bing" },
      "k",
    );
    assert.equal(q.get("engine"), "bing");
    assert.equal(q.get("mkt"), "pt-BR");
    assert.equal(q.get("cc"), null);
    assert.equal(q.get("location"), null);
  });
  test("normaliza: só links http(s) com título, máximo aplicado, domínio, provedor e mecanismo", async () => {
    const r = await pesquisarSerpApi(
      { consulta: "x", maximo: 5, mecanismo: "bing" },
      CHAVE_FICTICIA,
      { buscar: simulador(200, ORGANICOS) },
    );
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.resultados.length, 2);
    assert.deepEqual(
      r.resultados.map((x) => x.dominio),
      ["exemplo.invalid", "outra.invalid"],
    );
    assert.equal(r.resultados[1].data, "3 dias atrás");
    assert.ok(
      r.resultados.every(
        (x) => x.provedor === "serpapi" && x.mecanismo === "bing",
      ),
    );
  });
  test("401 → credencial_invalida; a chave não aparece no erro", async () => {
    const r = await pesquisarSerpApi(
      { consulta: "x", maximo: 5, mecanismo: "google" },
      CHAVE_FICTICIA,
      {
        buscar: simulador(401, { error: `Invalid API key: ${CHAVE_FICTICIA}` }),
      },
    );
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.erro, "credencial_invalida");
    assert.ok(!JSON.stringify(r).includes(CHAVE_FICTICIA));
  });
  test("429: franquia esgotada × limite por hora (pela mensagem)", () => {
    assert.equal(
      classificarErroSerpApi(429, "Your account has run out of searches."),
      "franquia_esgotada",
    );
    assert.equal(
      classificarErroSerpApi(429, "Too many requests per hour"),
      "limite_por_hora",
    );
    assert.equal(classificarErroSerpApi(503, ""), "indisponivel");
  });
  test("rede caída → indisponível, sem a chave no detalhe", async () => {
    const r = await pesquisarSerpApi(
      { consulta: "x", maximo: 5, mecanismo: "google" },
      CHAVE_FICTICIA,
      {
        buscar: (async () => {
          throw new Error(`connect ECONNREFUSED ?api_key=${CHAVE_FICTICIA}`);
        }) as typeof fetch,
      },
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.erro, "indisponivel");
    assert.ok(!JSON.stringify(r).includes(CHAVE_FICTICIA));
  });
  test("cancelamento → cancelada", async () => {
    const c = new AbortController();
    c.abort();
    const r = await pesquisarSerpApi(
      { consulta: "x", maximo: 5, mecanismo: "google", sinal: c.signal },
      CHAVE_FICTICIA,
      {
        buscar: (async (_u: unknown, i?: RequestInit) => {
          if (i?.signal?.aborted) throw new Error("aborted");
          return new Response("{}");
        }) as typeof fetch,
      },
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.erro, "cancelada");
  });
  test("Account API: campos oficiais; e-mail e chave não são guardados", async () => {
    const r = await consultarContaSerpApi(
      CHAVE_FICTICIA,
      simulador(200, {
        account_email: "ficticio@exemplo.invalid",
        api_key: CHAVE_FICTICIA,
        account_status: "Active",
        plan_name: "Free Plan",
        plan_monthly_price: 0,
        searches_per_month: 250,
        plan_searches_left: 240,
        extra_credits: 0,
        total_searches_left: 240,
        this_month_usage: 10,
        this_hour_searches: 2,
        account_rate_limit_per_hour: 50,
        plan_renewal_date: "2027-01-01",
      }),
    );
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.conta.pesquisasPorMes, 250);
    assert.equal(r.conta.limitePorHora, 50);
    assert.ok(!JSON.stringify(r.conta).includes("ficticio@"));
    assert.ok(!JSON.stringify(r.conta).includes(CHAVE_FICTICIA));
  });
});

const contaGratis = (x: Partial<ContaSerpApi> = {}): ContaSerpApi => ({
  sincronizadoEm: new Date().toISOString(),
  situacao: "Active",
  plano: "Free Plan",
  precoMensalUSD: 0,
  renovacao: "2027-01-01",
  pesquisasPorMes: 250,
  restantesDoPlano: 100,
  creditosExtras: 0,
  restantesTotal: 100,
  usoDoMes: 150,
  pesquisasNaHora: 3,
  limitePorHora: 50,
  bloqueio: null,
  ...x,
});

describe("franquia da SerpApi (avaliarConta)", () => {
  const agora = new Date();
  test("sem sincronização → saldo não confirmado (usa a alternativa gratuita)", () => {
    assert.deepEqual(avaliarConta(null, agora, false), {
      usar: false,
      motivo: "saldo_nao_confirmado",
    });
    assert.deepEqual(
      avaliarConta(contaGratis({ restantesTotal: null }), agora, false),
      { usar: false, motivo: "saldo_nao_confirmado" },
    );
  });
  test("plano gratuito com saldo → usa", () => {
    assert.deepEqual(avaliarConta(contaGratis(), agora, false), { usar: true });
  });
  test("plano gratuito: créditos extras (pagos) não contam", () => {
    assert.deepEqual(
      avaliarConta(
        contaGratis({
          restantesDoPlano: 0,
          creditosExtras: 100,
          restantesTotal: 100,
        }),
        agora,
        false,
      ),
      { usar: false, motivo: "franquia_esgotada" },
    );
  });
  test("plano pago sem serviços pagos autorizados → bloqueado", () => {
    assert.deepEqual(
      avaliarConta(contaGratis({ precoMensalUSD: 75 }), agora, false),
      { usar: false, motivo: "plano_pago_sem_autorizacao" },
    );
  });
  test("limite por hora: bloqueia por 1 h e libera depois", () => {
    const em = new Date(agora.getTime() - 10 * 60_000).toISOString();
    assert.deepEqual(
      avaliarConta(
        contaGratis({ bloqueio: { motivo: "limite_por_hora", em } }),
        agora,
        false,
      ),
      { usar: false, motivo: "limite_por_hora" },
    );
    const antigo = new Date(agora.getTime() - 61 * 60_000).toISOString();
    assert.deepEqual(
      avaliarConta(
        contaGratis({ bloqueio: { motivo: "limite_por_hora", em: antigo } }),
        agora,
        false,
      ),
      { usar: true },
    );
  });
  test("renovação reconhecida pela sincronização: novo saldo libera", () => {
    assert.deepEqual(
      avaliarConta(
        contaGratis({ restantesDoPlano: 0, restantesTotal: 0 }),
        agora,
        false,
      ),
      { usar: false, motivo: "franquia_esgotada" },
    );
    assert.deepEqual(
      avaliarConta(
        contaGratis({
          restantesDoPlano: 250,
          restantesTotal: 250,
          usoDoMes: 0,
        }),
        agora,
        false,
      ),
      { usar: true },
    );
  });
});

describe("configurações", () => {
  test("ausente ou inválida → padrão; orçamento pago padrão = zero e desligado", () => {
    assert.deepEqual(
      lerValor("orcamento", undefined),
      CONFIGURACOES.orcamento.padrao,
    );
    assert.equal(
      lerValor("orcamento", { servicosPagos: "sim" }).servicosPagos,
      false,
    );
    assert.equal(lerValor("orcamento", null).limiteMensalUSD, 0);
    assert.deepEqual(
      lerValor("voz", { vozId: "../../etc", velocidade: 1 }),
      VOZ_PADRAO,
    );
    assert.equal(lerValor("ia", undefined).provedorPadrao, "ollama");
  });
  test("dados sensíveis nunca são permitidos para provedores externos", () => {
    assert.equal(
      CONFIGURACOES.ia.esquema.safeParse({
        ...CONFIGURACOES.ia.padrao,
        dadosPermitidos: ["sensivel"],
      }).success,
      false,
    );
  });
  test("preço exige fonte (URL), versão e data", () => {
    const base = {
      provedor: "openai",
      modelo: "m",
      entradaPorMilhaoUSD: 1,
      saidaPorMilhaoUSD: 2,
      cacheEntradaPorMilhaoUSD: null,
      versao: "v1",
      atualizadoEm: "2026-12-10",
    };
    assert.equal(
      CONFIGURACOES.ia.esquema.shape.precos.element.safeParse({
        ...base,
        fonte: "https://exemplo.invalid/precos",
      }).success,
      true,
    );
    assert.equal(
      CONFIGURACOES.ia.esquema.shape.precos.element.safeParse({
        ...base,
        fonte: "achismo",
      }).success,
      false,
    );
  });
});

describe("voz", () => {
  test("só vozes pt-BR do Kokoro; gênero pelo nome do arquivo", () => {
    assert.deepEqual(vozDoArquivo("pf_dora.pt"), {
      id: "pf_dora",
      nome: "Dora",
      genero: "feminina",
      idioma: "pt-BR",
    });
    assert.equal(vozDoArquivo("pm_alex.pt")?.genero, "masculina");
    assert.equal(vozDoArquivo("af_heart.pt"), null);
    assert.equal(vozDoArquivo("bm_george.pt"), null);
    assert.equal(vozDoArquivo("pf_dora.pt.bak"), null);
  });
  test("dica de vocabulário: Jardis + empresas autorizadas + termos, até 200 caracteres", () => {
    const d = dicaDeVocabulario(["Nooo", "Netviu", "Pessoal"]);
    assert.ok(d.startsWith("Jardis, Nooo, Netviu"));
    assert.ok(d.includes("fornecedores"));
    assert.ok(
      dicaDeVocabulario(
        Array.from({ length: 50 }, (_, i) => `Empresa Fictícia ${i}`),
      ).length <= 200,
    );
  });
});

describe("qual IA responde (resposta do código)", () => {
  test("detecta perguntas sobre o próprio Jardis e pedidos de troca", () => {
    for (const t of [
      "Qual IA você está usando?",
      "Jardis, que modelo é esse?",
      "Você é o ChatGPT?",
      "Qual modelo você usa?",
    ])
      assert.equal(perguntaSobreProvedor(t), "qual", t);
    assert.equal(
      perguntaSobreProvedor("Use a OpenAI nesta pergunta"),
      "trocar",
    );
  });
  test("não confunde com perguntas gerais", () => {
    for (const t of [
      "O que é inteligência artificial?",
      "Qual o modelo de negócio da Nooo?",
      "Qual a melhor IA para estudar?",
      "Mostre meus fornecedores",
      "Troque o modelo de negócio da Nooo",
    ])
      assert.equal(perguntaSobreProvedor(t), null, t);
  });
  const provedores = [
    {
      id: "ollama",
      nome: "Ollama (local)",
      modelo: "qwen3.5:2b",
      padrao: false,
      estado: "disponivel",
      motivo: "local",
    },
    {
      id: "openai",
      nome: "OpenAI (API)",
      modelo: "modelo-ficticio",
      padrao: true,
      estado: "configurado_desativado",
      motivo: "não autorizado pelo proprietário",
    },
  ];
  test("padrão bloqueado: diz que segue no local e por quê", () => {
    const t = textoSobreProvedor("qual", "qual ia você usa?", provedores);
    assert.match(t, /qwen3\.5:2b/);
    assert.match(t, /não autorizado/);
  });
  test("pedido de troca não troca nem autoriza gasto", () => {
    const t = textoSobreProvedor("trocar", "use a openai", provedores);
    assert.match(t, /não pode ser usado agora/);
    assert.match(t, /não autoriza gastos/);
  });
});

describe("memória: o modelo não afirma ter guardado", () => {
  test("frases de memória são reconhecidas; frases comuns não", () => {
    for (const f of [
      "Os quatro itens foram identificados e estão disponíveis na minha memória.",
      "Essas informações foram salvas.",
      "Guardei os dados da empresa.",
    ])
      assert.ok(AFIRMACAO_DE_MEMORIA.test(f), f);
    for (const f of [
      "A Nooo tem fornecedores de embalagens.",
      "Não encontrei registro sobre isso.",
      "A memória RAM do computador é de 16 GB.",
    ])
      assert.ok(!AFIRMACAO_DE_MEMORIA.test(f), f);
  });
});

describe("cliente compatível: uso informado no fluxo", () => {
  test("pede include_usage e entrega o uso do último pedaço; caminho configurável", async () => {
    const chamadas: { url: string; corpo: Record<string, unknown> }[] = [];
    const fluxo = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: "Olá" } }] })}`,
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 4 } } })}`,
      "data: [DONE]",
      "",
    ].join("\n");
    const motor = criarMotorCompativelOpenAI({
      id: "sim",
      nome: "Simulador",
      provedor: "openai",
      modelo: "modelo-ficticio",
      local: false,
      pago: true,
      capacidades: ["conversar", "fluxo"],
      urlBase: () => "https://simulador.invalid",
      caminhoChat: "/v9/chat",
      usoNoFluxo: true,
      buscar: (async (url: string, i?: RequestInit) => {
        chamadas.push({ url, corpo: JSON.parse(String(i?.body)) });
        return new Response(fluxo);
      }) as typeof fetch,
    });
    let uso: UsoTokens | undefined;
    let texto = "";
    for await (const d of motor.conversarEmFluxo({
      mensagens: [{ papel: "usuario", conteudo: "oi" }],
      sinal: new AbortController().signal,
      aoUso: (u) => {
        uso = u;
      },
    }))
      texto += d;
    assert.equal(texto, "Olá");
    assert.deepEqual(uso, { entrada: 12, saida: 3, cache: 4 });
    assert.equal(chamadas[0].url, "https://simulador.invalid/v9/chat");
    assert.deepEqual(chamadas[0].corpo.stream_options, { include_usage: true });
  });
  test("sem uso informado, nada é inventado (local)", async () => {
    const motor = criarMotorCompativelOpenAI({
      id: "sim",
      nome: "Simulador",
      provedor: "openjarvis",
      modelo: "m",
      local: true,
      pago: false,
      capacidades: ["fluxo"],
      urlBase: () => "http://127.0.0.1:1",
      buscar: (async (_u: string, i?: RequestInit) => {
        assert.equal(JSON.parse(String(i?.body)).stream_options, undefined);
        return new Response(
          `data: ${JSON.stringify({ choices: [{ delta: { content: "x" } }] })}\ndata: [DONE]\n`,
        );
      }) as typeof fetch,
    });
    let uso: UsoTokens | undefined;
    for await (const pedaco of motor.conversarEmFluxo({
      mensagens: [],
      sinal: new AbortController().signal,
      aoUso: (u) => {
        uso = u;
      },
    }))
      void pedaco;
    assert.equal(uso, undefined);
  });
});
