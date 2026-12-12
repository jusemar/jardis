// Pesquisa PÚBLICA na conversa Geral (2026-12-11, 1º teste real do proprietário): a pergunta exata vai do
// preparo do turno ao modelo selecionado (Muse pelo Gateway, SIMULADO) e à central de pesquisa
// (DuckDuckGo SIMULADO), sem bloco interno, sem regras de negócio e sem empresas "envolvidas". Os registros
// que reproduziam a falha (um produto da Nooo e uma orientação do proprietário que só compartilham a
// palavra "produto") existem no banco. Controles: perguntas que apontam para os registros continuam
// empresariais (a proteção não foi afrouxada). Banco jardis_testes, dados fictícios, nenhuma chamada real.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { and, eq, inArray } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import {
  cachePesquisas,
  conversas,
  entidades,
  fatos,
  perfisPlataforma,
} from "@/db/schema";
import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import type { ContextoAutorizado } from "@/features/autenticacao/queries/obter-acesso";
import { reindexarEntidades } from "@/features/conhecimento/lib/indexar";
import type { EscopoConversa } from "@/features/contextos/lib/exigir-escopo-conversa";
import { prepararConhecimento } from "@/features/conversas/lib/conhecimento-turno";
import { fontesMarkdown } from "@/features/conversas/lib/pesquisa-conversa";
import { pesquisarParaConversa } from "@/features/conversas/lib/pesquisa-conversa-servidor";
import type { Turno } from "@/features/conversas/lib/turno";
import { classificarDados } from "@/features/motores/lib/envio-minimo";
import {
  salvarConfiguracao,
  salvarCredencial,
} from "@/features/plataforma/lib/configuracoes-servidor";
import {
  concluirUsoIA,
  escolherMotorConversa,
} from "@/features/plataforma/lib/provedores-ia";

import { admin, app, criarUsuario, idContexto, limpar } from "./apoio";

process.env.DATABASE_URL = process.env.DATABASE_URL_TESTES;
process.env.JARDIS_AGENTES_MODELO = "desligado";
delete process.env.JARDIS_AGENTES;
assert.ok(process.env.DATABASE_URL?.includes("/jardis_testes"));

const PERGUNTA =
  "Quais são os distribuidores de produtos de informática em Belo Horizonte e Contagem? Informe o nome das empresas, telefone, cidade e site, quando disponível.";
// Modelo das conversas aprovado em 2026-12-12 (elegível na consulta autenticada do Gateway).
const MUSE = "meta/muse-ember";
const CHAVE_GATEWAY = "vercel-gateway-ficticia-0123456789";
const suf = randomUUID().slice(0, 8);
const KIT = `Kit Pub${suf} fictício`;
const entidadesCriadas: string[] = [];
let prop: EscopoConversa;
const CONSULTA =
  "Quais são os distribuidores de produtos de informática em Belo Horizonte e Contagem";

/** Cache da central desta consulta no contexto pessoal (fictício): limpo antes e depois. */
async function limparCache() {
  await admin.db
    .delete(cachePesquisas)
    .where(
      and(
        eq(cachePesquisas.contextoId, await idContexto("pessoal")),
        eq(cachePesquisas.consulta, CONSULTA),
      ),
    );
}

function turnoDe(texto: string, conversaId: string): Turno {
  return {
    acesso: prop,
    escopo: { usuarioId: prop.usuarioId, contextoId: null, modo: "geral" },
    conversaId,
    texto,
    modoVoz: false,
    historicoMensagens: [{ papel: "usuario", conteudo: texto }],
    entidadesAnteriores: [],
    anteriores: { registradas: [], fatos: [], consultadas: [] },
    opcoes: {},
    origem: "texto",
    caracteres: texto.length,
    historico: 1,
    sinal: new AbortController().signal,
    liberar: () => undefined,
  } as unknown as Turno;
}

async function novaConversa() {
  const [c] = await comEscopo(
    { usuarioId: prop.usuarioId, contextoId: null, modo: "geral" },
    (tx) =>
      tx
        .insert(conversas)
        .values({
          contextoId: null,
          usuarioId: prop.usuarioId,
          titulo: "pesquisa pública",
        })
        .returning(),
  );
  return c!.id;
}

before(async () => {
  await limparCache();
  const slugs = ["nooo", "netviu", "vincis", "pessoal"];
  const id = await criarUsuario(
    "proprietario",
    slugs.map((slug) => ({ slug, papel: "administrador" as const })),
  );
  await admin.db
    .update(perfisPlataforma)
    .set({ acessoTransversal: true })
    .where(eq(perfisPlataforma.usuarioId, id));
  const ctxs: ContextoAutorizado[] = [];
  for (const slug of slugs)
    ctxs.push({
      id: await idContexto(slug),
      slug,
      nome: slug[0]!.toUpperCase() + slug.slice(1),
      tipo: slug === "pessoal" ? "pessoal" : "empresa",
      ficticio: true,
      papel: "administrador",
    });
  const permissoes = permissoesEfetivas("proprietario", "administrador");
  permissoes.add("conversas:geral");
  prop = {
    modo: "geral",
    usuarioId: id,
    papel: "proprietario",
    contexto: null,
    contextos: ctxs,
    permissoes,
  } as EscopoConversa;

  // Os registros que reproduziam a falha: só a palavra "produto" em comum com a pergunta.
  const nooo = await idContexto("nooo");
  const pessoal = await idContexto("pessoal");
  const [kit] = await admin.db
    .insert(entidades)
    .values({
      contextoId: nooo,
      tipo: "produto",
      nome: KIT,
      chave: `kit-pub-${suf}`,
      origem: "sistema",
      confirmacao: "verificado",
    })
    .returning();
  const [orientacao] = await admin.db
    .insert(entidades)
    .values({
      contextoId: pessoal,
      tipo: "aprendizado",
      nome: `Orientação fictícia ${suf}`,
      chave: `orientacao-pub-${suf}`,
      origem: "sistema",
      confirmacao: "verificado",
    })
    .returning();
  await admin.db.insert(fatos).values({
    contextoId: pessoal,
    entidadeId: orientacao!.id,
    atributo: "orientacao",
    valor: {
      tipo: "texto",
      valor:
        "Quando eu perguntar somente o preço de um produto, responda só o valor.",
    },
    valorTexto:
      "Quando eu perguntar somente o preço de um produto, responda só o valor.",
    confirmacao: "verificado",
    origem: "sistema",
  });
  entidadesCriadas.push(kit!.id, orientacao!.id);
  await reindexarEntidades(admin.db as never, [kit!.id, orientacao!.id]);

  // Muse pelo Gateway liberado, só dados públicos/gerais, SEM alternativa local (configuração real).
  await salvarCredencial(id, "vercel", CHAVE_GATEWAY, app.db);
  await salvarConfiguracao(
    id,
    "ia",
    {
      provedorPadrao: "vercel",
      modelos: { openai: "", vercel: MUSE, gemini: "", anthropic: "" },
      autorizados: {
        openai: false,
        vercel: true,
        gemini: false,
        anthropic: false,
      },
      precos: [
        {
          provedor: "vercel",
          modelo: MUSE,
          entradaPorMilhaoUSD: 0.1,
          saidaPorMilhaoUSD: 0.5,
          cacheEntradaPorMilhaoUSD: 0.004,
          fonte: "https://ai-gateway.vercel.sh/v1/models",
          versao: "teste",
          atualizadoEm: "2026-12-12",
          modalidade: "franquia_renovavel",
        },
      ],
      dadosPermitidos: ["publico", "geral"],
      alternativaLocal: false,
      esforcoRaciocinio: "low",
    },
    app.db,
  );
  await salvarConfiguracao(
    id,
    "orcamento",
    {
      servicosPagos: true,
      limitePorSolicitacaoUSD: 0.25,
      limitePorTarefaUSD: 0.25,
      limiteDiarioUSD: 0.5,
      limiteMensalUSD: 1,
    },
    app.db,
  );
});

after(async () => {
  await limparCache();
  if (entidadesCriadas.length)
    await admin.db
      .delete(entidades)
      .where(inArray(entidades.id, entidadesCriadas));
  await limpar();
});

describe("pergunta pública exata do proprietário (fluxo completo, simulado)", () => {
  test("preparo → Muse (Gateway simulado) → central (DuckDuckGo simulado): nada interno, nada bloqueado", async () => {
    const conversaId = await novaConversa();
    const turno = turnoDe(PERGUNTA, conversaId);

    // 1. Preparo do turno: sem bloco interno, sem registros, sem preferência e sem empresas envolvidas.
    const preparo = await prepararConhecimento(turno);
    const enviado = preparo.mensagens.map((m) => m.conteudo).join("\n");
    assert.equal(preparo.respostaDeterministica, null);
    assert.ok(!enviado.includes("[Informações do Jardis"), "sem bloco interno");
    assert.ok(!enviado.includes(KIT), "o produto da Nooo não entra");
    assert.ok(!/preço de um produto/.test(enviado), "a orientação não entra");
    assert.equal(classificarDados(preparo.mensagens), "geral");
    const meta = preparo.metadados.conhecimento as {
      entidadeIds: string[];
      preferencias: number;
      contextosEnvolvidos: string[];
    };
    assert.deepEqual(meta.entidadeIds, []);
    assert.equal(meta.preferencias, 0);
    assert.deepEqual(meta.contextosEnvolvidos, []);

    // 2. Modelo selecionado: o Muse, sem bloqueio e sem substituição; reserva feita.
    const corpos: Record<string, unknown>[] = [];
    const gateway = (async (url: string, init: RequestInit) => {
      assert.match(
        String(url),
        /ai-gateway\.vercel\.sh\/v1\/chat\/completions$/,
      );
      corpos.push(JSON.parse(String(init.body)));
      return new Response(
        'data: {"choices":[{"delta":{"content":"A Distribuidora Fictícia Alfa atende Contagem [1]."}}]}\n\n' +
          'data: {"choices":[],"usage":{"prompt_tokens":900,"completion_tokens":40}}\n\ndata: [DONE]\n\n',
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    }) as unknown as typeof fetch;
    const escolha = await escolherMotorConversa({
      usuarioId: prop.usuarioId,
      contextoId: null,
      conversaId,
      mensagens: preparo.mensagens,
      db: app.db,
      buscar: gateway,
    });
    assert.equal(escolha.bloqueio, null);
    assert.equal(escolha.semAlternativa, false);
    assert.equal(escolha.provedor, "vercel");
    assert.equal(escolha.motor.modelo, MUSE);
    assert.ok(escolha.reservaId);

    // 3. Pesquisa pela central: a consulta é a primeira frase; DuckDuckGo (simulado) responde.
    const consultas: string[] = [];
    const pesquisa = await pesquisarParaConversa(turno, () => undefined, {
      db: app.db,
      duckduckgo: async (consulta) => {
        consultas.push(consulta);
        return {
          ok: true as const,
          resultados: [
            {
              posicao: 1,
              titulo: "Distribuidora Fictícia Alfa — informática",
              url: "https://alfa-ficticia.invalid/contato",
              descricao:
                "Distribuidor de informática em Contagem (MG). Tel. (31) 0000-0000.",
              data: null,
              dominio: "alfa-ficticia.invalid",
              provedor: "duckduckgo" as const,
              mecanismo: "duckduckgo" as const,
            },
          ],
          injecao: [],
          ms: 1,
        };
      },
      verificar: async () => ({
        ok: true as const,
        permitido: true,
        categorias: [],
        injecao: [],
      }),
      esperar: async () => {},
    });
    assert.ok(pesquisa?.resultados, "pesquisou");
    assert.deepEqual(consultas, [CONSULTA]);

    // 4. Envio ao modelo: resultados como dados, nada interno, raciocínio baixo, sem troca de modelo.
    escolha.mensagens = [
      ...escolha.mensagens.slice(0, -1),
      pesquisa.bloco,
      ...escolha.mensagens.slice(-1),
    ];
    assert.equal(classificarDados(escolha.mensagens), "geral");
    let texto = "";
    for await (const d of escolha.motor.conversarEmFluxo({
      mensagens: escolha.mensagens,
      sinal: new AbortController().signal,
      aoUso: () => undefined,
    }))
      texto += d;
    assert.equal(corpos.length, 1, "uma chamada ao Gateway (simulado)");
    const corpo = corpos[0]!;
    assert.equal(corpo.model, MUSE);
    assert.equal(corpo.reasoning_effort, "low");
    assert.ok(!("models" in corpo));
    const conteudoEnviado = JSON.stringify(corpo.messages);
    assert.match(conteudoEnviado, /Distribuidora Fictícia Alfa/);
    assert.match(conteudoEnviado, /Belo Horizonte e Contagem/);
    assert.ok(!conteudoEnviado.includes("Informações do Jardis"));
    assert.ok(!conteudoEnviado.includes(KIT));
    assert.ok(!conteudoEnviado.includes(CHAVE_GATEWAY));

    // 5. Fontes pelo código, com o link devolvido pela pesquisa.
    const fontes = fontesMarkdown(
      texto,
      pesquisa.resultados,
      pesquisa.mecanismo!,
    );
    assert.match(fontes, /\(https:\/\/alfa-ficticia\.invalid\/contato\)/);
    await concluirUsoIA(escolha, { ok: true, latenciaMs: 10 }, app.db);
  });

  test("continuação pesquisa de novo com o assunto; conversa comum não pesquisa (DuckDuckGo simulado)", async () => {
    const consultas: string[] = [];
    const deps = {
      db: app.db,
      duckduckgo: async (consulta: string) => {
        consultas.push(consulta);
        return {
          ok: true as const,
          resultados: [
            {
              posicao: 1,
              titulo: "Distribuidora Fictícia Beta",
              url: "https://beta-ficticia.invalid/",
              descricao: "Informática em Betim (MG).",
              data: null,
              dominio: "beta-ficticia.invalid",
              provedor: "duckduckgo" as const,
              mecanismo: "duckduckgo" as const,
            },
          ],
          injecao: [],
          ms: 1,
        };
      },
      verificar: async () => ({
        ok: true as const,
        permitido: true,
        categorias: [],
        injecao: [],
      }),
      esperar: async () => {},
    };
    const continuacao = {
      ...turnoDe("E em Betim?", await novaConversa()),
      pesquisaAnterior: CONSULTA,
    } as Turno;
    const r = await pesquisarParaConversa(continuacao, () => undefined, deps);
    assert.ok(r?.resultados);
    assert.deepEqual(consultas, [`${CONSULTA}; E em Betim`]);
    for (const comum of [
      "Bom dia, Jardis! Tudo bem com você?",
      "Me explique, em poucas palavras, o que é um atacadista.",
    ])
      assert.equal(
        await pesquisarParaConversa(
          turnoDe(comum, await novaConversa()),
          () => undefined,
          deps,
        ),
        null,
        comum,
      );
    assert.equal(consultas.length, 1, "nenhuma pesquisa em conversa comum");
    // A consulta de continuação também fica no cache: limpa ao final.
    await admin.db
      .delete(cachePesquisas)
      .where(eq(cachePesquisas.consulta, `${CONSULTA}; E em Betim`));
  });

  test("controles: perguntas que apontam para os registros continuam protegidas", async () => {
    for (const pergunta of [
      "Quais são os meus fornecedores cadastrados?",
      `Qual é o preço do ${KIT}?`,
      "Quais distribuidores a Nooo tem cadastrados em Contagem?",
    ]) {
      const p = await prepararConhecimento(
        turnoDe(pergunta, await novaConversa()),
      );
      const classe =
        p.respostaDeterministica !== null
          ? "codigo"
          : classificarDados(p.mensagens);
      assert.ok(
        classe === "empresarial" || classe === "codigo",
        `${pergunta} → ${classe}`,
      );
    }
  });
});
