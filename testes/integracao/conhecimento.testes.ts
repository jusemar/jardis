// Conhecimento, conversa Geral e Obsidian (Etapa 11) — SEMPRE no banco jardis_testes, dados fictícios.
// O extrator é substituído por um falso determinístico (o modelo real é testado no e2e): aqui se
// valida o que o CÓDIGO garante — ancoragem, resolução, histórico, conflitos, RLS, projeção e sincronização.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";

import { and, eq, isNull, sql } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import {
  conflitosConhecimento,
  contextos,
  conversas,
  delegacoes,
  entidades,
  fatos,
  perfisPlataforma,
  relacoes,
} from "@/db/schema";
import type { Permissao } from "@/features/autenticacao/constants/permissoes";
import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import {
  aprenderDaMensagem,
  semMencaoDeEmpresas,
  textoDoAprendizado,
} from "@/features/conhecimento/lib/aprendizado";
import { definirGeradorEmbeddingParaTestes } from "@/features/conhecimento/lib/embeddings";
import {
  entidadesDoHistorico,
  historicoDosAtributos,
  textoDoHistorico,
} from "@/features/conhecimento/lib/historico";
import { reindexarEntidades } from "@/features/conhecimento/lib/indexar";
import { interpretarSolicitacao } from "@/features/conhecimento/lib/interpretar";
import { recuperarConhecimento } from "@/features/conhecimento/lib/recuperar";
import { garantirEntidade } from "@/features/conhecimento/lib/registrar";
import {
  AgenteSemPermissaoErro,
  consultarComoAgente,
} from "@/features/conhecimento/lib/servico-conhecimento";
import { projetarPendentes } from "@/features/conhecimento/obsidian/projetar";
import { sincronizarVault } from "@/features/conhecimento/obsidian/sincronizar";
import type {
  ExtratorConhecimento,
  PropostaRegistro,
  PropostaServico,
} from "@/features/conhecimento/types/conhecimento";
import type { EscopoConversa } from "@/features/contextos/lib/exigir-escopo-conversa";

import { admin, app, criarUsuario, limpar } from "./apoio";

// As bibliotecas usam a conexão padrão: aponta-a para o banco de TESTES (nunca o de desenvolvimento).
process.env.DATABASE_URL = process.env.DATABASE_URL_TESTES;
assert.ok(process.env.DATABASE_URL?.includes("/jardis_testes"));

const servico = (p: Partial<PropostaServico>): PropostaServico => ({
  prestador: null,
  cliente: null,
  servico: null,
  valor_reais: null,
  valor_anterior_reais: null,
  periodicidade: null,
  vencimento_dia: null,
  ...p,
});
const G = {
  a: "A Vincis cobra R$ 350,00 mensais pelos serviços de contabilidade prestados à Comercial Oliveira. O vencimento é todo dia 15.",
  b: "Quanto a Comercial Oliveira paga mensalmente à Vincis?",
  c: "A mensalidade da Comercial Oliveira passou para R$ 400,00 e agora vence todo dia 20.",
  d: "A Netviu paga R$ 49,90 mensais pela hospedagem do seu site.",
  e: "Na Vincis, os documentos dos clientes devem ser conferidos antes do fechamento mensal.",
  g: "Quando eu perguntar somente o preço de um produto, responda apenas o preço.",
  h: "A reunião de planejamento da Netviu acontece toda segunda-feira às 9h.",
  h2: "A reunião de planejamento da Netviu passou para terça-feira às 10h.",
  ambigua:
    "Jardis, a contabilidade da Vincis custa R$ 350,00 por mês e o pagamento vence todo dia 15.",
  vencimento: "O vencimento correto é dia 25.",
  invalida: "Essa informação não é mais válida.",
  errada: "A Gráfica Pontual fornece cartões de visita por R$ 120.",
  corrigir:
    "Você registrou na empresa errada. Essa informação pertence à Netviu.",
};
const SERVICOS: Record<string, PropostaServico[]> = {
  // Fornecimento em que o contrato de fornecimento do 2B devolveu [] (e o de serviços acertou).
  "O Atacado Leste fornece lixas d'água por R$ 4.": [
    servico({
      prestador: "Atacado Leste",
      servico: "lixas d'água",
      valor_reais: 4,
      periodicidade: "mensal",
    }),
  ],
  "A Vincis contratou a Papelaria Central para material de escritório por R$ 250 por mês.":
    [
      servico({
        prestador: "Papelaria Central",
        cliente: "A Vincis",
        servico: "material de escritório",
        valor_reais: 250,
        periodicidade: "mensal",
      }),
    ],
  [G.a]: [
    servico({
      prestador: "Vincis",
      cliente: "Comercial Oliveira",
      servico: "contabilidade",
      valor_reais: 350,
      periodicidade: "mensal",
      vencimento_dia: 15,
    }),
  ],
  [G.c]: [
    servico({
      prestador: "Comercial Oliveira",
      valor_reais: 400,
      periodicidade: "mensal",
      vencimento_dia: 20,
    }),
  ],
  // Papel trocado pelo modelo (Netviu como "prestador"): o código decide pelo verbo "paga".
  [G.d]: [
    servico({
      prestador: "Netviu",
      servico: "hospedagem do seu site",
      valor_reais: 49.9,
      periodicidade: "mensal",
    }),
  ],
  [G.ambigua]: [
    servico({
      prestador: "Vincis",
      cliente: "Jardis",
      servico: "contabilidade",
      valor_reais: 350,
      periodicidade: "mensal",
      vencimento_dia: 15,
    }),
  ],
};

const vazia: PropostaRegistro = {
  fornecedor: null,
  produto: null,
  preco_reais: null,
  preco_anterior_reais: null,
  pedido_minimo_unidades: null,
  prazo_entrega_dias: null,
  prazo_dias_uteis: null,
  condicao_pagamento: null,
  disponibilidade: null,
  telefone: null,
  email: null,
};

// Frases fictícias → o que o qwen3.5:2b devolveu nos testes manuais desta etapa (ou uma alucinação proposital).
const M = {
  aprender:
    "Jardis, a Distribuidora Horizonte fornece kits de transmissão para CG 160 por R$ 85, com pedido mínimo de 20 unidades e entrega em três dias úteis.",
  atualizar:
    "O fornecedor Horizonte aumentou o preço do kit de R$ 85 para R$ 92. O prazo agora é de cinco dias.",
  repetir:
    "A Distribuidora Horizonte vende o kit de transmissão CG 160 por R$ 92.",
  parecido:
    "A Horizonte Autopeças vende o kit de transmissão CG 160 por R$ 88 e o telefone deles é (00) 0000-1234.",
  ambiguo: "O pedido mínimo da Horizonte agora é 30 unidades.",
  aurora:
    "A Comercial Aurora vende corrente 428 por R$ 39,90, pagamento em 30 dias.",
  alucinado: "A Comercial Aurora vende retentor por 12 reais.",
  hipotese: "Acho que a Horizonte talvez faça desconto de 10% no kit.",
  conflitoAnterior:
    "A Distribuidora Horizonte baixou o preço do kit de R$ 80 para R$ 90.",
  confirmar:
    "O preço do kit de transmissão CG 160 na Distribuidora Horizonte é R$ 90.",
  terceiro:
    "A Distribuidora Horizonte informou que o pedido mínimo do kit de transmissão CG 160 é 40 unidades.",
  credencial:
    "A senha do portal da Distribuidora Horizonte é Xy9!abc e o pedido mínimo é 20 unidades.",
};
const RESPOSTAS: Record<string, PropostaRegistro[]> = {
  [M.aprender]: [
    {
      ...vazia,
      fornecedor: "Distribuidora Horizonte",
      produto: "kits de transmissão para CG 160",
      preco_reais: 85,
      pedido_minimo_unidades: 20,
      prazo_entrega_dias: 3,
      prazo_dias_uteis: true,
    },
  ],
  [M.atualizar]: [
    {
      ...vazia,
      fornecedor: "Horizonte",
      produto: "kit",
      preco_reais: 92,
      preco_anterior_reais: 85,
      prazo_entrega_dias: 5,
    },
  ],
  [M.repetir]: [
    {
      ...vazia,
      fornecedor: "Distribuidora Horizonte",
      produto: "kit de transmissão CG 160",
      preco_reais: 92,
    },
  ],
  [M.parecido]: [
    {
      ...vazia,
      fornecedor: "A Horizonte Autopeças",
      produto: "kit de transmissão CG 160",
      preco_reais: 88,
      telefone: "(00) 0000-1234",
    },
  ],
  [M.ambiguo]: [
    { ...vazia, fornecedor: "Horizonte", pedido_minimo_unidades: 30 },
  ],
  [M.aurora]: [
    {
      ...vazia,
      fornecedor: "Comercial Aurora",
      produto: "corrente 428",
      preco_reais: 39.9,
      condicao_pagamento: "30 dias",
    },
  ],
  // Alucinação: fornecedor e preço que NÃO estão na mensagem.
  [M.alucinado]: [
    {
      ...vazia,
      fornecedor: "Distribuidora Fantasma",
      produto: "retentor",
      preco_reais: 50,
    },
  ],
  [M.conflitoAnterior]: [
    {
      ...vazia,
      fornecedor: "Distribuidora Horizonte",
      produto: "kit",
      preco_reais: 90,
      preco_anterior_reais: 80,
    },
  ],
  [M.confirmar]: [
    {
      ...vazia,
      fornecedor: "Distribuidora Horizonte",
      produto: "kit de transmissão CG 160",
      preco_reais: 90,
    },
  ],
  [M.terceiro]: [
    {
      ...vazia,
      fornecedor: "Distribuidora Horizonte",
      produto: "kit de transmissão CG 160",
      pedido_minimo_unidades: 40,
    },
  ],
  [M.credencial]: [
    {
      ...vazia,
      fornecedor: "Distribuidora Horizonte",
      pedido_minimo_unidades: 20,
    },
  ],
};
let chamadasExtrator = 0;
let ultimoTextoExtrator = "";
const extrator: ExtratorConhecimento = {
  id: "falso",
  async extrair(texto) {
    chamadasExtrator++;
    ultimoTextoExtrator = texto;
    // O extrator recebe a frase sem a menção às empresas (semMencaoDeEmpresas).
    return (
      RESPOSTAS[texto] ??
      Object.entries(RESPOSTAS).find(
        ([k]) => semMencaoDeEmpresas(k, ctxs) === texto,
      )?.[1] ??
      []
    );
  },
  // Serviços: o que o qwen3.5:2b devolveu no protótipo desta etapa (inclusive os papéis trocados).
  async extrairServicos(texto) {
    chamadasExtrator++;
    ultimoTextoExtrator = texto;
    return (
      Object.entries(SERVICOS).find(
        ([k]) => k.includes(texto) || texto.includes(k),
      )?.[1] ?? []
    );
  },
};

type Ctx = EscopoConversa["contextos"][number];
let proprietario = "";
let restrito = "";
let ctxs: Ctx[] = [];
let vault = "";
const id = (slug: string) => ctxs.find((c) => c.slug === slug)!.id;

function escopoGeral(usuarioId = proprietario): EscopoConversa {
  const permissoes = new Set<Permissao>(
    permissoesEfetivas("proprietario", "administrador"),
  );
  permissoes.add("conversas:geral");
  return {
    modo: "geral",
    usuarioId,
    papel: "proprietario",
    contexto: null,
    contextos: ctxs,
    permissoes,
  };
}
const geral = {
  get banco() {
    return {
      usuarioId: proprietario,
      contextoId: null,
      modo: "geral" as const,
    };
  },
};
const aprender = (texto: string, escopo = escopoGeral()) =>
  aprenderDaMensagem({
    escopo,
    texto,
    conversaId: null,
    extrator,
    sinal: new AbortController().signal,
  });
const recuperar = (texto: string, anteriores?: string[]) =>
  comEscopo(geral.banco, (tx) =>
    recuperarConhecimento(tx, texto, {
      contextos: ctxs,
      entidadesAnteriores: anteriores,
    }),
  );

async function limparConhecimento() {
  await admin.db.execute(
    sql`truncate entidades, entidade_apelidos, fatos, relacoes, conflitos_conhecimento, alteracoes_conhecimento, documentos_busca, indice_termos, notas_projetadas cascade`,
  );
  await admin.db.delete(delegacoes);
}

before(async () => {
  await limparConhecimento();
  proprietario = await criarUsuario("proprietario", [
    { slug: "pessoal", papel: "administrador" },
    { slug: "nooo", papel: "administrador" },
    { slug: "netviu", papel: "administrador" },
    { slug: "vincis", papel: "administrador" },
    { slug: "jaaa", papel: "administrador" },
  ]);
  await admin.db
    .update(perfisPlataforma)
    .set({ acessoTransversal: true })
    .where(eq(perfisPlataforma.usuarioId, proprietario));
  restrito = await criarUsuario("usuario_autorizado", [
    { slug: "netviu", papel: "colaborador" },
  ]);
  const linhas = await admin.db.select().from(contextos);
  ctxs = linhas.map((c) => ({
    id: c.id,
    slug: c.slug,
    nome: c.nome,
    tipo: c.tipo,
    ficticio: c.ficticio,
    papel: "administrador" as const,
  }));
  vault = mkdtempSync(path.join(tmpdir(), "jardis-vault-teste-"));
});

after(async () => {
  definirGeradorEmbeddingParaTestes(null);
  await limparConhecimento();
  rmSync(vault, { recursive: true, force: true });
  await limpar();
  const g = globalThis as unknown as {
    __jardisBanco?: { pool: { end(): Promise<void> } };
  };
  await g.__jardisBanco?.pool.end();
});

/** O Drizzle embrulha o erro do PostgreSQL: a mensagem do RLS fica em `cause`. */
const negadoPeloRls = (e: unknown) =>
  /row-level security/.test(
    String((e as { cause?: Error }).cause?.message ?? e),
  );

const contar = (tipo: "fornecedor" | "produto") =>
  admin.db.$count(
    entidades,
    and(eq(entidades.tipo, tipo), eq(entidades.contextoId, id("nooo"))),
  );

describe("aprendizado, recuperação e atualização (conversa Geral)", () => {
  test("1. aprende o que foi dito na conversa, na empresa certa (Nooo, por domínio), com relação fornecedor→produto", async () => {
    const r = await aprender(M.aprender);
    assert.deepEqual(
      r.fatos.map((f) => f.acao),
      ["criado", "criado", "criado"],
    );
    assert.ok(r.fatos.every((f) => f.contexto === "Nooo"));
    assert.equal(await contar("fornecedor"), 1);
    assert.equal(await contar("produto"), 1);
    assert.equal(
      await admin.db.$count(relacoes, eq(relacoes.tipo, "fornece")),
      1,
    );
    assert.match(
      textoDoAprendizado(r)!,
      /Registrei na Nooo.*Distribuidora Horizonte.*R\$\s?85,00/,
    );
  });

  test("2. recupera numa NOVA conversa, sem pedir 'consulte a memória'", async () => {
    const r = await recuperar(
      "Qual o preço e o prazo do kit de transmissão na Horizonte?",
    );
    assert.match(r.texto, /\[Nooo\] Fornecedor: Distribuidora Horizonte/);
    assert.match(r.texto, /R\$\s?85,00/);
    assert.match(r.texto, /3 dias úteis/);
  });

  test("3/6. atualiza o fornecedor existente (sem criar outro) e preserva o histórico de preços", async () => {
    const r = await aprender(M.atualizar);
    const preco = r.fatos.find((f) => f.atributo === "Preço")!;
    assert.equal(preco.acao, "atualizado");
    assert.match(preco.anterior!, /85,00/);
    assert.match(preco.novo, /92,00/);
    assert.equal(
      r.fatos.find((f) => f.atributo === "Prazo de entrega")!.acao,
      "atualizado",
    );
    assert.equal(await contar("fornecedor"), 1);
    const historico = await admin.db
      .select()
      .from(fatos)
      .where(eq(fatos.atributo, "preco"))
      .orderBy(fatos.criadoEm);
    assert.deepEqual(
      historico.map((h) => h.valor.valor),
      [85, 92],
    );
    assert.ok(
      historico[0].validoAte && historico[0].substituidoPor === historico[1].id,
    );
    assert.equal(historico[1].validoAte, null);
    assert.match(
      (await recuperar("o preço do kit na Distribuidora Horizonte mudou?"))
        .texto,
      /R\$\s?92,00 \(registrado no Jardis em \d{2}\/\d{2}\/\d{4}; valor anterior, já substituído: R\$\s?85,00/,
    );
  });

  test("4. evita duplicidade: mesma informação com outra escrita não cria entidade nem fato", async () => {
    const r = await aprender(M.repetir);
    assert.deepEqual(
      r.fatos.map((f) => f.acao),
      ["inalterado"],
    );
    assert.equal(await contar("fornecedor"), 1);
    assert.equal(await contar("produto"), 1);
  });

  test("5. diferencia fornecedores com nomes semelhantes e pergunta quando é ambíguo", async () => {
    const r = await aprender(M.parecido);
    assert.ok(
      r.entidadesNovas.some((e) => e.startsWith("Horizonte Autopeças")),
    );
    assert.equal(await contar("fornecedor"), 2);
    assert.equal(await contar("produto"), 1, "o kit é o mesmo produto");
    const amb = await aprender(M.ambiguo);
    assert.equal(amb.fatos.length, 0);
    assert.match(
      amb.esclarecimentos[0].pergunta,
      /Distribuidora Horizonte.*Horizonte Autopeças|Horizonte Autopeças.*Distribuidora Horizonte/,
    );
  });

  test("7. produtos relacionados aos fornecedores (grafo) com as condições de cada um", async () => {
    const r = await recuperar(
      "Quais fornecedores vendem o kit de transmissão CG 160?",
    );
    const bloco = r.texto
      .split("• ")
      .find((b) => b.includes("Produto: Kits de transmissão"))!;
    assert.match(bloco, /Distribuidora Horizonte: .*R\$\s?92,00/);
    assert.match(bloco, /Horizonte Autopeças: .*R\$\s?88,00/);
  });

  test("8. consulta por nome, termo específico e identificador (SKU)", async () => {
    await aprender(M.aurora);
    const porTermo = await recuperar("telefone da Autopeças");
    assert.equal(porTermo.entidades[0].nome, "Horizonte Autopeças");
    assert.match(porTermo.texto, /0000-1234/);
    await comEscopo(geral.banco, async (tx) => {
      const [p] = await tx
        .select()
        .from(entidades)
        .where(eq(entidades.tipo, "produto"))
        .limit(1);
      await tx
        .update(entidades)
        .set({ identificadores: { sku: "KTCG160" } })
        .where(eq(entidades.id, p.id));
      await reindexarEntidades(tx, [p.id]);
    });
    const porSku = await recuperar("Temos o KTCG160 em algum fornecedor?");
    assert.equal(porSku.entidades[0].motivo, "identificador (SKU/GTIN)");
  });

  test("9. sem contaminação: entidade citada não arrasta outras; assunto alheio não injeta nada", async () => {
    const r = await recuperar("Qual o telefone da Horizonte Autopeças?");
    assert.ok(!r.texto.includes("Aurora"), r.texto);
    assert.ok(
      !r.texto.includes("Distribuidora Horizonte: Preço"),
      "não mistura os dados da Distribuidora",
    );
    assert.equal((await recuperar("Qual a capital da França?")).texto, "");
    assert.equal((await recuperar("Bom dia, tudo bem?")).texto, "");
  });

  test("17. não aprende alucinação do modelo, hipótese, pergunta nem credencial", async () => {
    const antes = await admin.db.$count(fatos);
    const alucinado = await aprender(M.alucinado);
    assert.equal(alucinado.fatos.length, 0);
    assert.ok(alucinado.rejeitados.some((x) => x.motivo.includes("Fantasma")));
    const chamadas = chamadasExtrator;
    assert.equal((await aprender(M.hipotese)).motivoNaoAvaliado, "hipotese");
    assert.equal(
      (await aprender("Qual o preço do kit na Horizonte?")).motivoNaoAvaliado,
      "pergunta",
    );
    assert.equal(
      (await aprender(M.credencial)).motivoNaoAvaliado,
      "credencial",
    );
    assert.equal(
      chamadasExtrator,
      chamadas,
      "o modelo nem é chamado nesses casos",
    );
    assert.equal(await admin.db.$count(fatos), antes);
    assert.equal(
      await admin.db.$count(
        entidades,
        eq(entidades.nome, "Distribuidora Fantasma"),
      ),
      0,
    );
  });

  test("13. detecta conflitos: anterior divergente, fonte mais fraca; confirmação do proprietário resolve", async () => {
    const c1 = await aprender(M.conflitoAnterior);
    assert.equal(c1.fatos[0].acao, "conflito");
    assert.match(
      textoDoAprendizado(c1)!,
      /Não alterei.*Qual é o valor correto/,
    );
    const precoAtual = () =>
      admin.db
        .select({ v: fatos.valor })
        .from(fatos)
        .innerJoin(entidades, eq(entidades.id, fatos.entidadeId))
        .where(
          and(
            eq(fatos.atributo, "preco"),
            isNull(fatos.validoAte),
            eq(entidades.nome, "Distribuidora Horizonte"),
          ),
        );
    assert.equal(
      (await precoAtual())[0].v.valor,
      92,
      "valor não muda sem esclarecimento",
    );
    const c2 = await aprender(M.confirmar);
    assert.equal(c2.fatos[0].acao, "atualizado");
    assert.equal((await precoAtual())[0].v.valor, 90);
    assert.equal(
      await admin.db.$count(
        conflitosConhecimento,
        eq(conflitosConhecimento.situacao, "resolvido"),
      ),
      1,
    );
    const c3 = await aprender(M.terceiro);
    assert.equal(c3.confirmacao, "terceiro");
    assert.equal(
      c3.fatos[0].acao,
      "conflito",
      "informação de terceiro não substitui a do proprietário",
    );
  });
});

describe("conversa integrada entre empresas e isolamento", () => {
  test("14/15. Nooo e Netviu na mesma conversa; troca de assunto e empresa sem trocar de chat", async () => {
    await comEscopo(geral.banco, async (tx) => {
      const e = await garantirEntidade(tx, {
        contextoId: id("netviu"),
        tipo: "conhecimento",
        nome: "Campanha de verão",
        prov: {
          origem: "conversa",
          confirmacao: "fornecido_proprietario",
          usuarioId: proprietario,
          evidencia: "teste",
        },
      });
      await reindexarEntidades(tx, [e.id]);
    });
    const i = interpretarSolicitacao(
      "Quais produtos da Nooo possuem melhores condições comerciais para uma futura campanha da Netviu?",
      ctxs,
    );
    assert.deepEqual(new Set(i.empresas), new Set(["Nooo", "Netviu"]));
    const ambos = await recuperar(
      "Quais produtos da Nooo possuem melhores condições comerciais para uma futura campanha da Netviu?",
    );
    assert.ok(
      ambos.entidades.some(
        (e) => e.contexto === "Nooo" && e.tipo === "produto",
      ),
    );
    const netviu = await recuperar("Como está a campanha de verão da Netviu?");
    assert.deepEqual(
      netviu.entidades.map((e) => e.contexto),
      ["Netviu"],
    );
    const nooo = await recuperar(
      "E o preço do kit na Distribuidora Horizonte?",
    );
    assert.ok(nooo.entidades.every((e) => e.contexto === "Nooo"));
    // Continuação: "e o prazo dela?" usa as entidades da resposta anterior.
    const cont = await recuperar(
      "e o prazo dela?",
      nooo.entidades.map((e) => e.id),
    );
    assert.match(cont.texto, /Distribuidora Horizonte/);
  });

  test("16. usuário sem autorização transversal: Geral bloqueada no banco, mesmo forçando o modo", async () => {
    const forcado = {
      usuarioId: restrito,
      contextoId: null,
      modo: "geral" as const,
    };
    assert.equal(
      (await comEscopo(forcado, (tx) => tx.select().from(entidades), app.db))
        .length,
      0,
    );
    await assert.rejects(
      comEscopo(
        forcado,
        (tx) =>
          tx
            .insert(conversas)
            .values({ contextoId: null, usuarioId: restrito, titulo: "x" }),
        app.db,
      ),
      negadoPeloRls,
    );
    // No contexto dele (Netviu) vê só a Netviu; não grava na Nooo.
    const proprio = {
      usuarioId: restrito,
      contextoId: id("netviu"),
      modo: "contexto" as const,
    };
    const vistos = await comEscopo(
      proprio,
      (tx) => tx.select({ c: entidades.contextoId }).from(entidades),
      app.db,
    );
    assert.ok(vistos.length > 0 && vistos.every((v) => v.c === id("netviu")));
    await assert.rejects(
      comEscopo(
        proprio,
        (tx) =>
          tx.insert(entidades).values({
            contextoId: id("nooo"),
            tipo: "fornecedor",
            nome: "Invasor",
            chave: "invasor",
            origem: "conversa",
            confirmacao: "fornecido_usuario",
          }),
        app.db,
      ),
      negadoPeloRls,
    );
    // Pedir a Nooo no contexto da Netviu não alcança nada da Nooo.
    const r = await comEscopo(
      proprio,
      (tx) =>
        recuperarConhecimento(tx, "fornecedores da Nooo kit Horizonte", {
          contextos: ctxs,
        }),
      app.db,
    );
    assert.ok(!r.texto.includes("Horizonte"));
  });

  test("12 (agentes). agente da Netviu lê só o que a delegação permite (produtos da Nooo, não fornecedores)", async () => {
    const humano = {
      usuarioId: proprietario,
      permissoes: escopoGeral().permissoes,
      contextos: ctxs,
      transversal: true,
    };
    const agente = {
      id: "marketing",
      atuaPor: ctxs.find((c) => c.slug === "netviu")!,
      capacidades: ["consultar_conhecimento"] as const,
    };
    const sem = await consultarComoAgente(
      agente,
      humano,
      "kit de transmissão da Nooo",
    );
    assert.ok(
      sem.entidades.every((e) => e.contexto === "Netviu"),
      "sem delegação, nada da Nooo",
    );
    await admin.db.insert(delegacoes).values({
      prestadorContextoId: id("netviu"),
      clienteContextoId: id("nooo"),
      escopos: ["catalogo:ler"],
      ativa: true,
    });
    const com = await consultarComoAgente(
      agente,
      humano,
      "kit de transmissão CG 160 da Nooo",
    );
    assert.ok(com.entidades.some((e) => e.tipo === "produto"));
    assert.ok(com.entidades.every((e) => e.tipo !== "fornecedor"));
    assert.ok(
      !com.texto.includes("Distribuidora Horizonte"),
      "preços de compra/fornecedores ficam fora do escopo de catálogo",
    );
    const semPermissao = {
      ...humano,
      permissoes: new Set<Permissao>(["conversas:usar"]),
    };
    await assert.rejects(
      consultarComoAgente(agente, semPermissao, "kit"),
      AgenteSemPermissaoErro,
    );
  });

  test("pgvector: busca semântica funciona quando um gerador de embeddings existe (simulado, sem modelo)", async () => {
    // Vetor determinístico por palavra (só para provar o caminho SQL do pgvector; não é um modelo).
    definirGeradorEmbeddingParaTestes(async (t) => {
      const v = new Array(768).fill(0);
      for (const p of t.toLowerCase().split(/\W+/))
        if (p) v[[...p].reduce((a, c) => a + c.charCodeAt(0), 0) % 768] += 1;
      return { vetor: v, modelo: "teste-deterministico" };
    });
    await comEscopo(geral.banco, async (tx) =>
      reindexarEntidades(
        tx,
        (await tx.select({ id: entidades.id }).from(entidades)).map(
          (e) => e.id,
        ),
      ),
    );
    const r = await recuperar("corrente 428");
    assert.ok(r.diagnostico.vetorial > 0);
    assert.equal(r.entidades[0].nome, "Corrente 428");
    definirGeradorEmbeddingParaTestes(null);
  });
});

describe("Obsidian (vault temporário)", () => {
  const arquivo = (rel: string) => path.join(vault, rel);
  const fornecedorNota =
    "Empresas/Nooo/Fornecedores/Distribuidora Horizonte.md";

  test("10/11. cria as notas automaticamente, com links do grafo e relações entre empresas", async () => {
    await projetarPendentes(vault);
    const nota = readFileSync(arquivo(fornecedorNota), "utf8");
    assert.match(
      nota,
      /^---\njardis_id: [0-9a-f-]{36}\ntipo: fornecedor\nempresa: nooo/,
    );
    assert.match(
      nota,
      /- Kits de transmissão para CG 160 · Preço: R\$\s?90,00/,
    );
    assert.match(
      nota,
      /\[\[Empresas\/Nooo\/Produtos\/Kits de transmissão para CG 160\|Kits de transmissão para CG 160\]\]/,
    );
    assert.match(nota, /R\$\s?85,00 → R\$\s?92,00/, "histórico na nota");
    const produto = readFileSync(
      arquivo("Empresas/Nooo/Produtos/Kits de transmissão para CG 160.md"),
      "utf8",
    );
    assert.match(
      produto,
      /Fornecido por: \[\[Empresas\/Nooo\/Fornecedores\/Distribuidora Horizonte\|Distribuidora Horizonte\]\]/,
    );
    const eco = readFileSync(arquivo("Ecossistema.md"), "utf8");
    assert.match(
      eco,
      /\[\[Empresas\/Netviu\/Netviu\|Netviu\]\] — Presta marketing.*\[\[Empresas\/Nooo\/Nooo\|Nooo\]\]/,
    );
    assert.match(
      readFileSync(arquivo("_Jardis/Pendências.md"), "utf8"),
      /informação é menos confiável/,
    );
    // Idempotente: projetar de novo não muda nada.
    const antes = readFileSync(arquivo(fornecedorNota), "utf8");
    await projetarPendentes(vault, { todas: true });
    assert.equal(readFileSync(arquivo(fornecedorNota), "utf8"), antes);
  });

  test("12. incorpora correção e anotação feitas no Obsidian, com histórico e sem ciclo", async () => {
    const original = readFileSync(arquivo(fornecedorNota), "utf8");
    const editada = original
      .replace(/(· Pedido mínimo: )20 unidades/, "$125 unidades")
      .replace(
        /## Anotações do proprietário\n/,
        "## Anotações do proprietário\nNegociar frete grátis acima de 50 kits.\n",
      );
    writeFileSync(arquivo(fornecedorNota), editada.replace(/\n/g, "\r\n")); // como o Windows salvaria
    const rel = await sincronizarVault(vault);
    assert.equal(rel.incorporadas, 1);
    const [minimo] = await admin.db
      .select()
      .from(fatos)
      .where(
        and(
          eq(fatos.atributo, "pedido_minimo"),
          isNull(fatos.validoAte),
          eq(fatos.origem, "obsidian"),
        ),
      );
    assert.equal(minimo.valor.valor, 25);
    assert.ok(minimo.revisadoProprietario);
    await projetarPendentes(vault);
    const reescrita = readFileSync(arquivo(fornecedorNota), "utf8");
    assert.match(reescrita, /Pedido mínimo: 25 unidades/);
    assert.match(reescrita, /Negociar frete grátis acima de 50 kits\./);
    assert.match(reescrita, /20 unidades → 25 unidades \(obsidian\)/);
    const segunda = await sincronizarVault(vault);
    assert.equal(segunda.incorporadas, 0, "sem ciclo de sincronização");
    assert.match(
      (await recuperar("pedido mínimo da Distribuidora Horizonte")).texto,
      /25 unidades/,
    );
  });

  test("13 (Obsidian). edição simultânea no Jardis e no Obsidian vira pendência, sem sobrescrever a nota", async () => {
    await aprender(
      "A Distribuidora Horizonte vende o kit de transmissão CG 160 com pedido mínimo de 30 unidades.",
    ).catch(() => null);
    // Força a mudança no banco por um caminho determinístico (o extrator falso não conhece a frase acima).
    await comEscopo(geral.banco, async (tx) => {
      await tx.execute(
        sql`update entidades set versao = versao + 1 where nome = 'Distribuidora Horizonte'`,
      );
      await tx.execute(sql`update fatos set valor = '{"tipo":"prazo","valor":7,"unidade":"dias"}'::jsonb, valor_texto = '7 dias'
                             where atributo = 'prazo_entrega' and valido_ate is null`);
    });
    const nota = readFileSync(arquivo(fornecedorNota), "utf8").replace(
      /(Prazo de entrega: )5 dias/,
      "$16 dias",
    );
    writeFileSync(arquivo(fornecedorNota), nota);
    const rel = await sincronizarVault(vault);
    assert.ok(
      rel.pendencias.some((p) => p.includes("mudou no Jardis e no Obsidian")),
      JSON.stringify(rel.pendencias),
    );
    await projetarPendentes(vault, { todas: true });
    assert.match(
      readFileSync(arquivo(fornecedorNota), "utf8"),
      /Prazo de entrega: 6 dias/,
      "a nota do proprietário fica intacta",
    );
    // O proprietário salva de novo (após conferir) → agora é incorporado.
    writeFileSync(arquivo(fornecedorNota), nota + "\n");
    await comEscopo(geral.banco, (tx) =>
      tx.execute(
        sql`update notas_projetadas set versao_entidade = (select versao from entidades e where e.id = entidade_id)`,
      ),
    );
    const rel2 = await sincronizarVault(vault);
    assert.equal(rel2.incorporadas, 1);
  });

  test("renomear (identidade estável), criar nota nova sem duplicar e apagar (arquivamento seguro)", async () => {
    await projetarPendentes(vault);
    renameSync(
      arquivo("Empresas/Nooo/Fornecedores/Comercial Aurora.md"),
      arquivo("Empresas/Nooo/Fornecedores/Comercial Aurora Peças.md"),
    );
    writeFileSync(
      arquivo("Empresas/Nooo/Fornecedores/Atacado Boreal.md"),
      "## Dados\n- E-mail: compras@boreal.exemplo\n\nFornecedor indicado por um amigo.\n",
    );
    writeFileSync(
      arquivo("Empresas/Nooo/Fornecedores/Distribuidora Horizonte (cópia).md"),
      "## Dados\n- Telefone: (00) 0000-9999\n",
    );
    const rel = await sincronizarVault(vault);
    assert.equal(rel.renomeadas, 1);
    assert.equal(
      rel.criadas,
      2,
      "Boreal e a nota '(cópia)' (nome diferente) são entidades novas",
    );
    const [aurora] = await admin.db
      .select()
      .from(entidades)
      .where(eq(entidades.nome, "Comercial Aurora Peças"));
    assert.ok(aurora, "renomeada, mesma entidade");
    assert.match(
      (await recuperar("Comercial Aurora")).texto,
      /Comercial Aurora Peças/,
      "nome antigo vira apelido",
    );
    await projetarPendentes(vault);
    const boreal = readFileSync(
      arquivo("Empresas/Nooo/Fornecedores/Atacado Boreal.md"),
      "utf8",
    );
    assert.match(boreal, /jardis_id: /);
    assert.match(boreal, /- E-mail: compras@boreal\.exemplo/);
    assert.match(boreal, /Fornecedor indicado por um amigo\./);
    // Nota nova com o nome de um que já existe → pendência, sem duplicar.
    writeFileSync(
      arquivo("Empresas/Nooo/Fornecedores/Distribuidora Horizonte Ltda.md"),
      "## Dados\n- Telefone: (00) 0000-7777\n",
    );
    const dup = await sincronizarVault(vault);
    assert.ok(dup.pendencias.some((p) => p.includes("já existe")));
    assert.equal(await contar("fornecedor"), 5);
    unlinkSync(
      arquivo("Empresas/Nooo/Fornecedores/Distribuidora Horizonte Ltda.md"),
    );
    // Apagar a nota arquiva (não apaga do banco) e ela some da recuperação.
    unlinkSync(arquivo("Empresas/Nooo/Fornecedores/Atacado Boreal.md"));
    const del = await sincronizarVault(vault);
    assert.equal(del.arquivadas, 1);
    const [arquivada] = await admin.db
      .select()
      .from(entidades)
      .where(eq(entidades.nome, "Atacado Boreal"));
    assert.equal(arquivada.situacao, "arquivada");
    assert.equal((await recuperar("Atacado Boreal")).texto, "");
  });

  test("21. conhecimento persiste após 'reinício' (nova conexão)", async () => {
    const g = globalThis as unknown as {
      __jardisBanco?: { pool: { end(): Promise<void> } };
    };
    await g.__jardisBanco?.pool.end();
    g.__jardisBanco = undefined;
    assert.match(
      (await recuperar("preço do kit na Distribuidora Horizonte")).texto,
      /R\$\s?90,00/,
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Correções finais da Etapa 11: intenção, datas/prazos e empresa explícita.
// ---------------------------------------------------------------------------------------------
const Q = {
  consulta:
    "Jardis, qual é o preço atual do kit de transmissão da Distribuidora Horizonte na Nooo e qual empresa do meu ecossistema seria responsável por criar uma campanha de marketing para esse produto?",
  negociar: "Negocie com a Distribuidora Horizonte o kit por R$ 80.",
  cotar: "Peça à Distribuidora Horizonte uma cotação de 50 kits por R$ 75.",
  autorizar:
    "Pode comprar 20 kits da Distribuidora Horizonte por R$ 92, está autorizado.",
  hipotese: "E se a Distribuidora Horizonte cobrar R$ 100 pelo kit?",
  planejar:
    "Monte um plano para negociar o kit da Distribuidora Horizonte abaixo de R$ 85.",
  misto:
    "A Distribuidora Horizonte baixou o preço do kit para R$ 88. Qual fornecedor está mais barato?",
  vincis:
    "A Vincis contratou a Papelaria Central para material de escritório por R$ 250 por mês.",
  atualizar:
    "A Distribuidora Horizonte aumentou o preço do kit de R$ 88 para R$ 91.",
  netviu:
    "A Distribuidora Solar fornece capacetes por R$ 120, bom produto para uma campanha da Netviu.",
};
// O extrator falso "alucina" registros até para perguntas e ordens: prova que quem bloqueia é o CÓDIGO.
for (const t of [
  Q.consulta,
  Q.negociar,
  Q.cotar,
  Q.autorizar,
  Q.hipotese,
  Q.planejar,
])
  RESPOSTAS[t] = [
    {
      ...vazia,
      fornecedor: "Distribuidora Horizonte",
      produto: "kit",
      preco_reais: 80,
    },
  ];
RESPOSTAS["A Distribuidora Horizonte baixou o preço do kit para R$ 88."] = [
  {
    ...vazia,
    fornecedor: "Distribuidora Horizonte",
    produto: "kit",
    preco_reais: 88,
  },
];
RESPOSTAS[Q.atualizar] = [
  {
    ...vazia,
    fornecedor: "Distribuidora Horizonte",
    produto: "kit",
    preco_reais: 91,
    preco_anterior_reais: 88,
  },
];
RESPOSTAS[Q.vincis] = [
  {
    ...vazia,
    fornecedor: "Papelaria Central",
    produto: "material de escritório",
    preco_reais: 250,
  },
];
RESPOSTAS[Q.netviu] = [
  {
    ...vazia,
    fornecedor: "Distribuidora Solar",
    produto: "capacetes",
    preco_reais: 120,
  },
];

describe("intenção: consultas e pedidos não alteram o conhecimento", () => {
  before(async () => {
    await limparConhecimento();
    await aprender(M.aprender);
  });
  const contagens = async () => ({
    fatos: await admin.db.$count(fatos),
    alteracoes: Number(
      (
        await admin.db.execute<{ n: string }>(
          sql`select count(*) as n from alteracoes_conhecimento`,
        )
      ).rows[0].n,
    ),
    entidades: await admin.db.$count(entidades),
  });

  test("consulta, execução, autorização, hipótese e planejamento: nada gravado, extrator nem chamado", async () => {
    const antes = await contagens();
    const chamadas = chamadasExtrator;
    const esperado: Record<string, string> = {
      [Q.consulta]: "pergunta",
      [Q.negociar]: "execucao",
      [Q.cotar]: "execucao",
      [Q.autorizar]: "autorizacao",
      [Q.hipotese]: "hipotese",
      [Q.planejar]: "planejamento",
    };
    for (const [texto, motivo] of Object.entries(esperado)) {
      const r = await aprender(texto);
      assert.equal(r.motivoNaoAvaliado, motivo, texto);
      assert.equal(r.fatos.length, 0);
      assert.equal(textoDoAprendizado(r), null);
    }
    assert.equal(chamadasExtrator, chamadas);
    assert.deepEqual(await contagens(), antes);
  });

  test("mensagem mista: aprende só a frase de atualização; a pergunta não vira dado", async () => {
    const r = await aprender(Q.misto);
    assert.deepEqual(
      r.fatos.map((f) => [f.acao, f.novo?.replace(/\s/g, " ")]),
      [["atualizado", "R$ 88,00"]],
    );
    assert.match(textoDoAprendizado(r) ?? "", /^Atualizei na Nooo/);
  });

  test("atualização legítima continua funcionando, com histórico", async () => {
    const r = await aprender(Q.atualizar);
    assert.deepEqual(
      r.fatos.map((f) =>
        [f.acao, f.anterior, f.novo].map((v) => v?.replace(/\s/g, " ")),
      ),
      [["atualizado", "R$ 88,00", "R$ 91,00"]],
    );
    assert.match(
      textoDoAprendizado(r) ?? "",
      /^Atualizei na Nooo: .*preço de R\$\s88,00 para R\$\s91,00\. O valor anterior ficou no histórico\.$/,
    );
  });
});

describe("datas e prazos no conhecimento entregue ao modelo", () => {
  test("prazo é duração após o pedido; data de registro só quando a pergunta pede histórico", async () => {
    const simples = (
      await recuperar(
        "qual o prazo de entrega do kit na Distribuidora Horizonte",
      )
    ).texto;
    assert.match(simples, /Prazo de entrega 3 dias úteis após o pedido/);
    assert.doesNotMatch(
      simples,
      /registrado no Jardis em|desde|\d{2}\/\d{2}\/\d{4}/,
    );
    const historico = (
      await recuperar(
        "quando o preço do kit da Distribuidora Horizonte foi atualizado?",
      )
    ).texto;
    assert.match(historico, /registrado no Jardis em \d{2}\/\d{2}\/\d{4}/);
  });
});

describe("organização por empresa: contexto explícito tem prioridade", () => {
  test("fornecedor da Vincis fica na Vincis (a regra de fornecedores → Nooo não impede)", async () => {
    const r = await aprender(Q.vincis);
    assert.deepEqual([...new Set(r.fatos.map((f) => f.contexto))], ["Vincis"]);
    // "A Vincis contratou… por mês": rota de serviços; o 2B real devolveu os nomes com o papel certo,
    // mas os papéis são decididos pelo código ("Vincis contratou" → Vincis é cliente → despesa).
    assert.match(ultimoTextoExtrator, /Vincis contratou/);
    assert.ok(
      r.fatos.some(
        (f) => f.atributo === "Natureza" && /despesa prevista/.test(f.novo),
      ),
    );
    const [papelaria] = await admin.db
      .select()
      .from(entidades)
      .where(eq(entidades.nome, "Papelaria Central"));
    assert.equal(papelaria.contextoId, id("vincis"));
    assert.doesNotMatch(textoDoAprendizado(r) ?? "", /empresa de compras/);
  });

  test("empresa citada como prestadora de outro serviço (campanha da Netviu) não recebe o fornecedor", async () => {
    const r = await aprender(Q.netviu);
    assert.deepEqual([...new Set(r.fatos.map((f) => f.contexto))], ["Nooo"]);
    assert.match(
      textoDoAprendizado(r) ?? "",
      /Coloquei na Nooo por ser a empresa de compras/,
    );
  });
});

describe("histórico comercial completo e respostas sem duplicidade", () => {
  // Estado após os blocos anteriores: Horizonte/kit R$ 85 → 88 → 91 (Nooo); Papelaria Central (Vincis).
  const historico = async (pergunta: string, atributos?: string[]) => {
    const r = await recuperar(pergunta);
    return comEscopo(geral.banco, (tx) =>
      historicoDosAtributos(tx, entidadesDoHistorico(r.entidades), {
        contextos: ctxs,
        atributos,
      }),
    );
  };

  test("todas as versões do preço, em ordem, cada fato uma vez, atual separado dos anteriores", async () => {
    const series = await historico(
      "quais foram os preços anteriores do kit da Distribuidora Horizonte?",
      ["preco"],
    );
    assert.equal(
      series.length,
      1,
      "só a entidade citada; fornecedor e produto não duplicam",
    );
    const valores = series[0].versoes.map((v) => v.valor.replace(/\s/g, " "));
    assert.deepEqual(valores, ["R$ 85,00", "R$ 88,00", "R$ 91,00"]);
    assert.deepEqual(
      series[0].versoes.map((v) => v.encerradoEm === null),
      [false, false, true],
    );
    const texto = textoDoHistorico(series, false)!.replace(/ /g, " ");
    assert.match(texto, /\*\*R\$ 91,00 — atual\*\*/);
    assert.match(texto, /R\$ 85,00 — registrado em .*substituído em/);
    assert.match(texto, /não são condições disponíveis hoje/);
  });

  test("generalizado: prazo e pedido mínimo também têm histórico; outra empresa (Vincis) também", async () => {
    const prazos = await historico(
      "como o prazo de entrega do kit da Distribuidora Horizonte mudou?",
      ["prazo_entrega", "pedido_minimo"],
    );
    assert.deepEqual(prazos.map((s) => s.atributo).sort(), [
      "pedido_minimo",
      "prazo_entrega",
    ]);
    const vincis = await historico(
      "quais foram os preços da Papelaria Central?",
      ["preco", "valor"],
    );
    assert.ok(vincis.length >= 1);
    assert.ok(vincis.every((s) => s.contexto === "Vincis"));
  });

  test("conhecimento entregue ao modelo: o mesmo fato aparece uma vez (fornecedor × produto)", async () => {
    const r = await recuperar(
      "qual o preço do kit de transmissão na Distribuidora Horizonte?",
    );
    assert.ok(r.entidades.length >= 2, "fornecedor e produto recuperados");
    const texto = r.texto.replace(/ /g, " ");
    assert.equal(texto.match(/R\$ 91,00/g)?.length, 1, texto);
    assert.match(texto, /condições no bloco do produto/);
  });
});

describe("aprendizado empresarial generalizado (além de fornecedores e produtos)", () => {
  before(async () => {
    await limparConhecimento();
  });
  RESPOSTAS[G.errada] = [
    {
      ...vazia,
      fornecedor: "Gráfica Pontual",
      produto: "cartões de visita",
      preco_reais: 120,
    },
  ];
  const entidadeDe = async (nome: string) =>
    await admin.db.select().from(entidades).where(eq(entidades.nome, nome));
  const ctxNome = (id_: string) => ctxs.find((c) => c.id === id_)?.nome;
  const valores = (r: Awaited<ReturnType<typeof aprender>>) =>
    r.fatos.map((f) => [
      f.contexto,
      f.entidade,
      f.objeto ?? "",
      f.atributo,
      f.acao,
      (f.novo ?? "").replace(/\s/g, " "),
    ]);
  let ultimo: Awaited<ReturnType<typeof aprender>>;
  const anteriores = () => ({
    registradas: [
      ...new Set(ultimo.fatos.map((f) => f.entidadeId!).filter(Boolean)),
    ],
    fatos: ultimo.fatos.map((f) => f.fatoId!).filter(Boolean),
    consultadas: [],
  });
  const aprenderCom = (texto: string, ant?: ReturnType<typeof anteriores>) =>
    aprenderDaMensagem({
      escopo: escopoGeral(),
      texto,
      conversaId: null,
      extrator,
      sinal: new AbortController().signal,
      anteriores: ant,
    });

  test("A. receita de serviço da Vincis: cliente, serviço, valor, periodicidade, vencimento — nada na Nooo", async () => {
    ultimo = await aprender(G.a);
    assert.deepEqual(valores(ultimo), [
      [
        "Vincis",
        "Comercial Oliveira",
        "Contabilidade",
        "Valor",
        "criado",
        "R$ 350,00",
      ],
      [
        "Vincis",
        "Comercial Oliveira",
        "Contabilidade",
        "Periodicidade",
        "criado",
        "mensal",
      ],
      [
        "Vincis",
        "Comercial Oliveira",
        "Contabilidade",
        "Vencimento",
        "criado",
        "todo dia 15",
      ],
      [
        "Vincis",
        "Comercial Oliveira",
        "Contabilidade",
        "Natureza",
        "criado",
        "receita prevista (valor contratado, a receber)",
      ],
    ]);
    const [cliente] = await entidadeDe("Comercial Oliveira");
    assert.equal(cliente.tipo, "cliente");
    assert.equal(ctxNome(cliente.contextoId), "Vincis");
    const [serv] = await entidadeDe("Contabilidade");
    assert.equal(serv.tipo, "servico");
    assert.equal(
      await admin.db.$count(entidades, eq(entidades.contextoId, id("nooo"))),
      0,
    );
    assert.match(
      textoDoAprendizado(ultimo) ?? "",
      /^Registrei na Vincis: Comercial Oliveira, Contabilidade/,
    );
    assert.doesNotMatch(
      textoDoAprendizado(ultimo) ?? "",
      /empresa de compras|recebid|pag[oa]\b/,
    );
  });

  test("B. consulta posterior recupera o valor contratado (previsto), sem gravar nada", async () => {
    const antes = await admin.db.$count(fatos);
    const r = await aprender(G.b);
    assert.equal(r.motivoNaoAvaliado, "pergunta");
    const texto = (await recuperar(G.b)).texto.replace(/\u00a0/g, " ");
    assert.match(
      texto,
      /\[Vincis\] (Cliente: Comercial Oliveira|Serviço: Contabilidade)/,
    );
    assert.match(texto, /Valor R\$ 350,00/);
    assert.match(texto, /receita prevista \(valor contratado, a receber\)/);
    assert.equal(await admin.db.$count(fatos), antes);
  });

  test("C. atualização natural sem citar a empresa: acha o cliente e o serviço, preserva o histórico", async () => {
    ultimo = await aprender(G.c);
    const efetivos = valores(ultimo).filter((v) => v[4] === "atualizado");
    assert.deepEqual(
      efetivos.map((v) => [v[0], v[3], v[5]]),
      [
        ["Vincis", "Valor", "R$ 400,00"],
        ["Vincis", "Vencimento", "todo dia 20"],
      ],
    );
    const [cliente] = await entidadeDe("Comercial Oliveira");
    const versoes = await admin.db
      .select()
      .from(fatos)
      .where(
        and(eq(fatos.entidadeId, cliente.id), eq(fatos.atributo, "valor")),
      );
    assert.equal(versoes.length, 2);
    assert.match(
      textoDoAprendizado(ultimo) ?? "",
      /valor de R\$\s350,00 para R\$\s400,00/,
    );
  });

  test("correção de um valor por referência ('o vencimento correto é dia 25'), com histórico", async () => {
    ultimo = await aprenderCom(G.vencimento, anteriores());
    assert.deepEqual(
      valores(ultimo).map((v) => [v[3], v[4], v[5]]),
      [["Vencimento", "atualizado", "todo dia 25"]],
    );
  });

  test("D. despesa de outra empresa (Netviu): papel decidido pelo verbo, mesmo com o modelo trocando", async () => {
    ultimo = await aprender(G.d);
    assert.deepEqual(
      valores(ultimo).map((v) => [v[0], v[1], v[3], v[5]]),
      [
        ["Netviu", "Hospedagem do site", "Valor", "R$ 49,90"],
        ["Netviu", "Hospedagem do site", "Periodicidade", "mensal"],
        [
          "Netviu",
          "Hospedagem do site",
          "Natureza",
          "despesa prevista (valor contratado, a pagar)",
        ],
      ],
    );
  });

  test("invalidação: 'essa informação não é mais válida' encerra os fatos da última resposta (histórico preservado)", async () => {
    const r = await aprenderCom(G.invalida, anteriores());
    assert.match(textoDoAprendizado(r) ?? "", /Encerrei 3 informações/);
    const [hosp] = await entidadeDe("Hospedagem do site");
    const abertos = await admin.db
      .select()
      .from(fatos)
      .where(and(eq(fatos.entidadeId, hosp.id), isNull(fatos.validoAte)));
    assert.equal(abertos.length, 0);
    assert.ok(
      (await admin.db.select().from(fatos).where(eq(fatos.entidadeId, hosp.id)))
        .length >= 3,
    );
  });

  test("valor ambíguo quanto à natureza: registra na Vincis (citada) sem presumir receita ou despesa, e pergunta", async () => {
    const r = await aprender(G.ambigua);
    assert.ok(r.fatos.length >= 3);
    assert.ok(r.fatos.every((f) => f.contexto === "Vincis"));
    assert.ok(!r.fatos.some((f) => f.atributo === "Natureza"));
    assert.match(
      textoDoAprendizado(r) ?? "",
      /cobrado pela Vincis de um cliente ou é uma despesa da Vincis\?/,
    );
    assert.equal(
      await admin.db.$count(entidades, eq(entidades.contextoId, id("nooo"))),
      0,
    );
  });

  test("E. procedimento da Vincis: orientação empresarial, não produto nem condição de compra", async () => {
    const r = await aprender(G.e);
    assert.equal(chamadasExtrator >= 0, true);
    const [proc] = await admin.db
      .select()
      .from(entidades)
      .where(
        and(
          eq(entidades.tipo, "procedimento"),
          eq(entidades.contextoId, id("vincis")),
        ),
      );
    assert.ok(proc, "procedimento criado na Vincis");
    assert.match(
      textoDoAprendizado(r) ?? "",
      /^Registrei na Vincis como regra ou procedimento: “Os documentos dos clientes devem ser conferidos/,
    );
  });

  test("F. correção de empresa: o registro errado é invalidado (auditado) e recriado na empresa certa", async () => {
    ultimo = await aprender(G.errada);
    assert.match(textoDoAprendizado(ultimo) ?? "", /Registrei na Nooo/);
    const r = await aprenderCom(G.corrigir, anteriores());
    assert.match(
      textoDoAprendizado(r) ?? "",
      /Corrigi a empresa: “Gráfica Pontual” estava na Nooo por engano/,
    );
    const graficas = await entidadeDe("Gráfica Pontual");
    const naNooo = graficas.find((g) => g.contextoId === id("nooo"))!;
    const naNetviu = graficas.find((g) => g.contextoId === id("netviu"))!;
    assert.equal(naNooo.situacao, "arquivada");
    assert.equal(naNetviu.situacao, "ativa");
    const produtos = await entidadeDe("Cartões de visita");
    assert.equal(
      produtos.find((g) => g.contextoId === id("nooo"))?.situacao,
      "arquivada",
    );
    const preco = await admin.db
      .select()
      .from(fatos)
      .where(
        and(
          eq(fatos.entidadeId, naNetviu.id),
          eq(fatos.atributo, "preco"),
          isNull(fatos.validoAte),
        ),
      );
    assert.equal(preco.length, 1);
    const auditoria = await admin.db.execute<{ evento: string }>(
      sql`select evento from alteracoes_conhecimento where entidade_id = ${naNooo.id} order by id`,
    );
    assert.ok(auditoria.rows.some((x) => x.evento === "entidade_invalidada"));
    // Não aparece mais como conhecimento válido.
    const texto = (
      await recuperar("Qual o preço dos cartões de visita da Gráfica Pontual?")
    ).texto;
    assert.doesNotMatch(texto, /\[Nooo\]/);
    assert.match(texto, /\[Netviu\]/);
  });

  test("G. preferência de comunicação aprendida e usada só quando relevante", async () => {
    const r = await aprender(G.g);
    assert.match(
      textoDoAprendizado(r) ?? "",
      /^Guardei como preferência permanente/,
    );
    const [pref] = await admin.db
      .select()
      .from(entidades)
      .where(eq(entidades.tipo, "aprendizado"));
    assert.equal(ctxNome(pref.contextoId), "Pessoal");
    const { preferenciasRelevantes } =
      await import("@/features/conhecimento/lib/preferencias");
    const relevantes = await comEscopo(geral.banco, (tx) =>
      preferenciasRelevantes(tx, "Qual é o preço do kit de transmissão?", ctxs),
    );
    assert.equal(relevantes.length, 1);
    const alheias = await comEscopo(geral.banco, (tx) =>
      preferenciasRelevantes(
        tx,
        "Me dê uma dica para organizar a semana.",
        ctxs,
      ),
    );
    assert.equal(alheias.length, 0);
    // Repetir com outras palavras não duplica: atualiza a mesma orientação.
    await aprender(
      "Quando eu perguntar somente o preço de um produto, responda só o preço, sem outros detalhes.",
    );
    assert.equal(
      await admin.db.$count(entidades, eq(entidades.tipo, "aprendizado")),
      1,
    );
  });

  test("H. conhecimento não previsto (reunião da Netviu): registra, recupera e atualiza sem implementação específica", async () => {
    const r = await aprender(G.h);
    assert.match(
      textoDoAprendizado(r) ?? "",
      /^Registrei na Netviu \(Reunião de planejamento\)/,
    );
    const texto = (
      await recuperar("Quando acontece a reunião de planejamento da Netviu?")
    ).texto;
    assert.match(texto, /segunda-feira às 9h/);
    const r2 = await aprender(G.h2);
    assert.match(
      textoDoAprendizado(r2) ?? "",
      /^Atualizei na Netviu \(Reunião de planejamento\).*histórico/,
    );
    assert.equal(
      await admin.db.$count(entidades, eq(entidades.tipo, "conhecimento")),
      1,
    );
  });

  test("fornecimento: se o contrato de fornecimento vier vazio, o de serviços é lido como fornecedor/produto/preço", async () => {
    const r = await aprender("O Atacado Leste fornece lixas d'água por R$ 4.");
    assert.deepEqual(
      r.fatos.map((f) => [
        f.contexto,
        f.entidade,
        f.objeto,
        f.atributo,
        f.novo.replace(/\s/g, " "),
      ]),
      [["Nooo", "Atacado Leste", "Lixas d'água", "Preço", "R$ 4,00"]],
    );
    // A periodicidade "mensal" inventada pelo modelo não entra (não está no texto).
    assert.ok(!r.fatos.some((f) => f.atributo === "Periodicidade"));
  });

  test("informação geral sem verbo previsto (teste 10): registra na Vincis com a frase, recupera em outra consulta", async () => {
    const r = await aprender(
      "Jardis, todas as sextas-feiras, a Vincis realiza uma reunião interna para avaliar as pendências da semana.",
    );
    assert.deepEqual(
      r.fatos.map((f) => [f.contexto, f.atributo, f.acao]),
      [["Vincis", "Informação", "criado"]],
    );
    const t = textoDoAprendizado(r) ?? "";
    assert.match(
      t,
      /^Registrei na Vincis: “Todas as sextas-feiras, a Vincis realiza uma reunião interna/,
    );
    // Teste 11: outra conversa, outras palavras ("rotina de reuniões internas").
    const rec = (
      await recuperar(
        "Jardis, o que você sabe sobre a rotina de reuniões internas da Vincis?",
      )
    ).texto;
    assert.match(rec, /sextas-feiras/);
    assert.match(rec, /\[Vincis\]/);
  });

  test("nota de texto livre não entra por uma palavra comum ('semana') numa pergunta de outro assunto", async () => {
    const rec = (
      await recuperar(
        "Mudando de assunto: me dê uma dica rápida para organizar a semana.",
      )
    ).texto;
    assert.doesNotMatch(rec, /sextas-feiras/);
  });

  test("atualização de uma informação geral: mesma nota, versão anterior no histórico", async () => {
    const r = await aprender(
      "A reunião interna da Vincis passou para as quintas-feiras.",
    );
    assert.deepEqual(
      r.fatos.map((f) => [f.atributo, f.acao]),
      [["Informação", "atualizado"]],
    );
    const rec = (await recuperar("Quando é a reunião interna da Vincis?"))
      .texto;
    // Atual em destaque; o anterior só como "já substituído" (histórico), e o título acompanha a versão atual.
    assert.match(
      rec,
      /Conhecimento: Reunião interna\n  - Informação A reunião interna da Vincis passou para as quintas-feiras/,
    );
    assert.match(rec, /já substituído: Todas as sextas-feiras/);
  });

  test("atualização pelo assunto, com poucas palavras em comum: mesma nota", async () => {
    await aprender(
      "Toda segunda-feira, às 8h, a Netviu faz uma reunião de alinhamento com a equipe de desenvolvimento.",
    );
    const r = await aprender(
      "A reunião de alinhamento da Netviu passou para as terças-feiras às 9h.",
    );
    assert.deepEqual(
      r.fatos.map((f) => [f.contexto, f.acao]),
      [["Netviu", "atualizado"]],
    );
    // A confirmação usa o nome atual (o título gerado da frase antiga foi renomeado, com auditoria).
    assert.match(
      textoDoAprendizado(r) ?? "",
      /^Atualizei na Netviu \(Reunião de alinhamento\): “A reunião de alinhamento/,
    );
  });

  test("rotina pessoal em primeira pessoa (teste 12): contexto Pessoal, frase preservada (dia, duração, período)", async () => {
    const r = await aprender(
      "Jardis, todas as quartas-feiras eu estudo inteligência artificial durante uma hora no período da noite.",
    );
    assert.deepEqual(
      r.fatos.map((f) => [f.contexto, f.atributo]),
      [["Pessoal", "Informação"]],
    );
    assert.match(
      textoDoAprendizado(r) ?? "",
      /^Registrei no seu contexto pessoal: “Todas as quartas-feiras eu estudo inteligência artificial durante uma hora no período da noite\.”/,
    );
    const rec = (await recuperar("Quando eu estudo inteligência artificial?"))
      .texto;
    assert.match(rec, /quartas-feiras.*uma hora.*noite/);
    // Teste 13: pergunta genérica com um único termo em comum ("quartas"), forma singular e forma curta.
    for (const pergunta of [
      "Jardis, o que eu faço às quartas-feiras?",
      "O que eu tenho na quarta-feira à noite?",
      "Tenho algum hábito na quarta?",
    ])
      assert.match(
        (await recuperar(pergunta)).texto,
        /quartas-feiras eu estudo/,
        pergunta,
      );
    // Sem termo em comum: nada é puxado (não envia memória à toa).
    assert.doesNotMatch(
      (await recuperar("Que esporte eu pratico às sextas à tarde?")).texto,
      /estudo inteligência/,
    );
  });

  test("exemplos inéditos: conhecimento adquirido e responsabilidade; sem dono claro → pergunta", async () => {
    const a = await aprender(
      "Aprendi que índices compostos aceleram consultas com filtros múltiplos.",
    );
    assert.equal(a.fatos[0]?.contexto, "Pessoal");
    const b = await aprender(
      "A Vincis é responsável pelo fechamento fiscal da Nooo.",
    );
    assert.ok(
      b.fatos.length === 0 || b.fatos.every((f) => f.atributo === "Informação"),
    );
    const c = await aprender("O escritório fecha às 18h nas sextas.");
    assert.equal(c.fatos.length, 0);
    assert.match(
      textoDoAprendizado(c) ?? "",
      /de qual empresa.*ou é pessoal\? Não registrei nada/,
    );
  });

  test("tarefa atual não vira orientação permanente; conversa solta não vira conhecimento", async () => {
    for (const t of [
      "Responda em tópicos.",
      "Hoje estou cansado.",
      "Vou almoçar agora.",
      "Eu gostaria de entender melhor o mercado de motos.",
      "Obrigado, Jardis, foi muito útil essa resposta.",
    ]) {
      const r = await aprender(t);
      assert.equal(r.fatos.length, 0, t);
    }
  });
});

describe("Obsidian: sem pastas vazias", () => {
  test("remover a última nota de um tipo remove a pasta vazia; a raiz da empresa e anotações ficam", async () => {
    const { removerArquivo } =
      await import("@/features/conhecimento/obsidian/vault");
    const v = mkdtempSync(path.join(tmpdir(), "jardis-vault-pastas-"));
    try {
      mkdirSync(path.join(v, "Empresas/Nooo/Fornecedores"), {
        recursive: true,
      });
      mkdirSync(path.join(v, "Empresas/Vincis/Clientes"), { recursive: true });
      writeFileSync(
        path.join(v, "Empresas/Nooo/Fornecedores/Contabilidade.md"),
        "x",
      );
      writeFileSync(path.join(v, "Empresas/Vincis/Clientes/A.md"), "x");
      writeFileSync(
        path.join(v, "Empresas/Vincis/Clientes/minha anotação.md"),
        "x",
      );
      await removerArquivo(v, "Empresas/Nooo/Fornecedores/Contabilidade.md");
      await removerArquivo(v, "Empresas/Vincis/Clientes/A.md");
      assert.ok(!existsSync(path.join(v, "Empresas/Nooo/Fornecedores")));
      assert.ok(existsSync(path.join(v, "Empresas/Nooo")));
      assert.ok(
        existsSync(path.join(v, "Empresas/Vincis/Clientes/minha anotação.md")),
      );
    } finally {
      rmSync(v, { recursive: true, force: true });
    }
  });
});
