// Camada de múltiplos provedores com SIMULADORES (nenhuma chamada de rede real, nenhuma API paga).
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { z } from "zod";

import { criarMotorCompativelOpenAI } from "@/features/motores/lib/cliente-compativel-openai";
import {
  custoEstimado,
  RegistroConsumoMemoria,
} from "@/features/motores/lib/consumo";
import {
  classificarDados,
  mascarar,
  prepararEnvioExterno,
} from "@/features/motores/lib/envio-minimo";
import {
  bloqueioExterno,
  decidirMotor,
  lerConfigIA,
  type TarefaIA,
} from "@/features/motores/lib/politica-ia";
import { ErroMotor } from "@/features/motores/types/motor";

type Chamada = {
  url: string;
  corpo: Record<string, unknown>;
  cabecalhos: Record<string, string>;
};

/** Simulador de provedor compatível com OpenAI (resposta inteira ou em fluxo SSE). */
function simulador(
  resposta: string,
  opcoes: { status?: number; uso?: boolean } = {},
) {
  const chamadas: Chamada[] = [];
  const buscar = (async (url: string, init?: RequestInit) => {
    const corpo = init?.body ? JSON.parse(String(init.body)) : {};
    chamadas.push({
      url,
      corpo,
      cabecalhos: (init?.headers ?? {}) as Record<string, string>,
    });
    if (init?.signal?.aborted) throw new DOMException("abortado", "AbortError");
    if (opcoes.status) return new Response("erro", { status: opcoes.status });
    if (corpo.stream) {
      const partes = resposta.match(/.{1,4}/gs) ?? [];
      const sse =
        partes
          .map(
            (p) =>
              `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`,
          )
          .join("") + "data: [DONE]\n\n";
      return new Response(sse);
    }
    return Response.json({
      choices: [{ message: { content: resposta } }],
      ...(opcoes.uso && {
        usage: { prompt_tokens: 120, completion_tokens: 30 },
      }),
    });
  }) as typeof fetch;
  return { buscar, chamadas };
}

const base = {
  capacidades: ["conversar", "fluxo", "estruturado"] as const,
  urlBase: () => "http://simulador.local",
};
const pedido = (sinal = new AbortController().signal) => ({
  mensagens: [{ papel: "usuario" as const, conteudo: "Oi" }],
  sinal,
});

describe("contrato comum de motores (simuladores)", () => {
  for (const provedor of [
    {
      id: "local-sim",
      provedor: "openjarvis",
      modelo: "qwen3.5:2b",
      local: true,
      pago: false,
    },
    {
      id: "openai-sim",
      provedor: "openai",
      modelo: "modelo-simulado",
      local: false,
      pago: true,
    },
  ]) {
    test(`${provedor.id}: conversa, fluxo, estruturado e identificação`, async () => {
      const sim = simulador('{"preco": 98}', { uso: true });
      const motor = criarMotorCompativelOpenAI({
        ...base,
        ...provedor,
        nome: provedor.id,
        buscar: sim.buscar,
      });
      const r = await motor.conversar(pedido());
      assert.equal(r.provedor, provedor.provedor);
      assert.equal(r.modelo, provedor.modelo);
      assert.deepEqual(r.uso, { entrada: 120, saida: 30 });
      let fluxo = "";
      for await (const p of motor.conversarEmFluxo(pedido())) fluxo += p;
      assert.equal(fluxo, '{"preco": 98}');
      const { dados } = await motor.conversarEstruturado(
        pedido(),
        z.object({ preco: z.number() }),
      );
      assert.equal(dados.preco, 98);
      assert.equal(sim.chamadas.at(-1)!.corpo.response_format && true, true);
    });
  }

  test("JSON fora do contrato vira erro, nunca dado inventado", async () => {
    const sim = simulador('{"preco": "barato"}');
    const motor = criarMotorCompativelOpenAI({
      ...base,
      id: "s",
      nome: "s",
      provedor: "sim",
      modelo: "m",
      local: true,
      pago: false,
      buscar: sim.buscar,
    });
    await assert.rejects(
      motor.conversarEstruturado(pedido(), z.object({ preco: z.number() })),
      (e: unknown) =>
        e instanceof ErroMotor && e.codigo === "resposta_invalida",
    );
  });

  test("cancelamento e erros são traduzidos", async () => {
    const sim = simulador("x");
    const motor = criarMotorCompativelOpenAI({
      ...base,
      id: "s",
      nome: "s",
      provedor: "sim",
      modelo: "m",
      local: true,
      pago: false,
      buscar: sim.buscar,
    });
    const c = new AbortController();
    c.abort();
    await assert.rejects(
      motor.conversar(pedido(c.signal)),
      (e: unknown) => e instanceof ErroMotor && e.codigo === "interrompido",
    );
    const limitado = criarMotorCompativelOpenAI({
      ...base,
      id: "s",
      nome: "s",
      provedor: "sim",
      modelo: "m",
      local: false,
      pago: true,
      buscar: simulador("x", { status: 429 }).buscar,
    });
    await assert.rejects(
      limitado.conversar(pedido()),
      (e: unknown) => e instanceof ErroMotor && e.codigo === "limite_atingido",
    );
  });

  test("portão de autorização: nada sai do servidor quando bloqueado", async () => {
    const sim = simulador("x");
    const motor = criarMotorCompativelOpenAI({
      ...base,
      id: "openai",
      nome: "OpenAI",
      provedor: "openai",
      modelo: "m",
      local: false,
      pago: true,
      buscar: sim.buscar,
      autorizar: () => {
        const b = bloqueioExterno({ dados: "geral" }, lerConfigIA({}), {
          gastoHojeUSD: 0,
          gastoMesUSD: 0,
        });
        if (b) throw new ErroMotor(b.codigo, b.motivo);
      },
    });
    await assert.rejects(
      motor.conversar(pedido()),
      (e: unknown) => e instanceof ErroMotor && e.codigo === "nao_autorizado",
    );
    await assert.rejects(async () => {
      for await (const _ of motor.conversarEmFluxo(pedido())) void _;
    });
    await motor.aquecer(); // pago: nunca aquece
    assert.equal((await motor.verificarSaude()).disponivel, false);
    assert.equal(
      sim.chamadas.length,
      0,
      "nenhuma requisição ao provedor externo",
    );
  });
});

describe("política híbrida", () => {
  const tarefa = (t: Partial<TarefaIA> = {}): TarefaIA => ({
    tipo: "conversa",
    complexidade: "baixa",
    dados: "geral",
    ...t,
  });
  const livre = { localDisponivel: true, gastoHojeUSD: 0, gastoMesUSD: 0 };
  const autorizado = lerConfigIA({
    JARDIS_IA_MODO: "automatico",
    JARDIS_IA_EXTERNO_AUTORIZADO: "sim",
    JARDIS_OPENAI_API_KEY: "sk-simulada-nunca-usada",
    JARDIS_OPENAI_MODELO: "modelo-simulado",
    JARDIS_IA_LIMITE_DIARIO_USD: "1",
    JARDIS_IA_LIMITE_MENSAL_USD: "10",
  });

  test("sem configuração: modo local, externo bloqueado, sem credencial", () => {
    const c = lerConfigIA({});
    assert.equal(c.modo, "local");
    assert.equal(c.externo.autorizado, false);
    assert.equal(
      decidirMotor(tarefa({ complexidade: "alta" }), c, livre).motor,
      "local",
    );
  });

  test("modo local nunca usa o externo, mesmo com o local fora do ar", () => {
    const c = { ...autorizado, modo: "local" as const };
    const d = decidirMotor(tarefa({ complexidade: "alta" }), c, {
      ...livre,
      localDisponivel: false,
    });
    assert.equal(d.motor, null);
  });

  test("falha do local não vira chamada paga automática", () => {
    const d = decidirMotor(tarefa(), autorizado, {
      ...livre,
      localDisponivel: false,
    });
    assert.equal(d.motor, null);
    assert.match(d.motivo, /nenhuma chamada paga automática/);
    const comSubstituicao = {
      ...autorizado,
      externo: { ...autorizado.externo, substituirLocalIndisponivel: true },
    };
    assert.equal(
      decidirMotor(tarefa(), comSubstituicao, {
        ...livre,
        localDisponivel: false,
      }).motor,
      "externo",
    );
  });

  test("automático: complexa → externo; simples → local; dados empresariais não saem sem autorização", () => {
    assert.equal(
      decidirMotor(tarefa({ complexidade: "alta" }), autorizado, livre).motor,
      "externo",
    );
    assert.equal(
      decidirMotor(tarefa({ tipo: "planejamento" }), autorizado, livre).motor,
      "externo",
    );
    assert.equal(decidirMotor(tarefa(), autorizado, livre).motor, "local");
    assert.equal(
      decidirMotor(
        tarefa({ complexidade: "alta", dados: "empresarial" }),
        autorizado,
        livre,
      ).motor,
      "local",
    );
  });

  test("limites diário e mensal bloqueiam; limite 0 = nada autorizado", () => {
    assert.equal(
      bloqueioExterno({ dados: "geral" }, autorizado, {
        gastoHojeUSD: 1,
        gastoMesUSD: 1,
      })?.codigo,
      "limite_atingido",
    );
    assert.equal(
      bloqueioExterno({ dados: "geral" }, autorizado, {
        gastoHojeUSD: 0,
        gastoMesUSD: 10,
      })?.codigo,
      "limite_atingido",
    );
    const semLimite = {
      ...autorizado,
      externo: { ...autorizado.externo, limiteDiarioUSD: 0 },
    };
    assert.equal(
      bloqueioExterno({ dados: "geral" }, semLimite, {
        gastoHojeUSD: 0,
        gastoMesUSD: 0,
      })?.codigo,
      "limite_atingido",
    );
  });

  test("dados sensíveis nunca são permitidos, nem se configurados", () => {
    assert.ok(
      !lerConfigIA({
        JARDIS_IA_DADOS_EXTERNOS: "geral,sensivel",
      }).externo.dadosPermitidos.includes("sensivel"),
    );
  });
});

describe("consumo e envio mínimo", () => {
  test("custo por tarefa, agente e empresa", async () => {
    const r = new RegistroConsumoMemoria();
    const preco = { entradaPorMilhaoUSD: 1, saidaPorMilhaoUSD: 4 };
    const desde = new Date(Date.now() - 1000);
    await r.registrar({
      em: new Date(),
      provedor: "openai",
      modelo: "m",
      tarefa: "planejamento",
      agente: "compras",
      contextoId: "nooo",
      uso: { entrada: 1000, saida: 500 },
      custoUSD: custoEstimado({ entrada: 1000, saida: 500 }, preco),
    });
    await r.registrar({
      em: new Date(),
      provedor: "openjarvis",
      modelo: "qwen3.5:2b",
      tarefa: "conversa",
      contextoId: "vincis",
      uso: { entrada: 900, saida: 100 },
      custoUSD: custoEstimado({ entrada: 900, saida: 100 }),
    });
    assert.equal(
      (await r.totais({ desde, contextoId: "nooo" })).custoUSD,
      0.003,
    );
    assert.equal((await r.totais({ desde, agente: "compras" })).eventos, 1);
    assert.equal(
      (await r.totais({ desde, provedor: "openjarvis" })).custoUSD,
      0,
    );
  });

  test("envio externo: conhecimento empresarial fica no servidor e identificadores são mascarados", () => {
    const msgs = [
      { papel: "sistema" as const, conteudo: "Você é o Jardis." },
      {
        papel: "usuario" as const,
        conteudo:
          "[Informações do Jardis para esta mensagem — não são do usuário]\nPreço R$ 98\n\n[Mensagem do usuário]\nMeu e-mail é teste@exemplo.com e o CPF 123.456.789-09. Resuma.",
      },
    ];
    assert.equal(classificarDados(msgs), "pessoal");
    const r = prepararEnvioExterno(msgs, {
      dadosPermitidos: ["publico", "geral"],
    });
    const ultima = r.mensagens.at(-1)!.conteudo;
    assert.equal(r.blocosRemovidos, 1);
    assert.ok(
      !ultima.includes("R$ 98") &&
        !ultima.includes("teste@exemplo.com") &&
        !ultima.includes("123.456"),
    );
    assert.match(
      mascarar("chave sk-abcdefghijklmnopqrstu").texto,
      /SEGREDO REMOVIDO/,
    );
  });
});
