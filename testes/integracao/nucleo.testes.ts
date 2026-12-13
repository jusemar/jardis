// Núcleo compartilhado Home/Admin (2026-12-06): a preparação REAL do turno (a mesma de /api/conversas/fluxo,
// usada pelas duas interfaces), no banco jardis_testes, com dados fictícios e SEM chamar o modelo.
// Verifica: listagem de registros existentes (cenário do relatório do Codex), isolamento, capacidades pelo
// registro sem criar tarefa, pedido educado ainda vira tarefa, perguntas gerais sem regras de negócio nem
// "nada encontrado", e a resposta determinística de ausência preservada para fatos do proprietário.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import {
  contextos,
  conversas,
  entidades,
  fatos,
  perfisPlataforma,
  tarefas,
  vinculosContexto,
} from "@/db/schema";
import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import type { ContextoAutorizado } from "@/features/autenticacao/queries/obter-acesso";
import { reindexarEntidades } from "@/features/conhecimento/lib/indexar";
import type { EscopoConversa } from "@/features/contextos/lib/exigir-escopo-conversa";
import { prepararConhecimento } from "@/features/conversas/lib/conhecimento-turno";

import { admin, criarUsuario, idContexto, limpar } from "./apoio";

process.env.DATABASE_URL = process.env.DATABASE_URL_TESTES;
process.env.JARDIS_AGENTES_MODELO = "desligado";
delete process.env.JARDIS_AGENTES;
assert.ok(process.env.DATABASE_URL?.includes("/jardis_testes"));

type Preparo = Awaited<ReturnType<typeof prepararConhecimento>>;
const sufixo = randomUUID().slice(0, 8);
const contextosCriados: string[] = [];

async function turno(acesso: EscopoConversa, texto: string): Promise<Preparo> {
  const escopo =
    acesso.modo === "geral"
      ? {
          usuarioId: acesso.usuarioId,
          contextoId: null,
          modo: "geral" as const,
        }
      : {
          usuarioId: acesso.usuarioId,
          contextoId: acesso.contexto.id,
          modo: "contexto" as const,
        };
  const [conv] = await comEscopo(escopo, (tx) =>
    tx
      .insert(conversas)
      .values({
        contextoId: escopo.contextoId,
        usuarioId: acesso.usuarioId,
        titulo: "teste núcleo",
      })
      .returning(),
  );
  return prepararConhecimento({
    acesso,
    escopo,
    conversaId: conv!.id,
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
  } as never);
}

const enviado = (p: Preparo) => p.mensagens.map((m) => m.conteudo).join("\n");

let colaborador: EscopoConversa;
let proprietario: EscopoConversa;

before(async () => {
  // Cenário do relatório do Codex: um colaborador num contexto fictício com um fornecedor; outro
  // contexto (sem vínculo) com outro fornecedor, que nunca pode aparecer.
  const criados: ContextoAutorizado[] = [];
  for (const prefixo of ["nucleo", "alheio"]) {
    const [c] = await admin.db
      .insert(contextos)
      .values({
        slug: `${prefixo}-${sufixo}`,
        nome: `${prefixo} fictício ${sufixo}`,
        tipo: "empresa",
      })
      .returning();
    contextosCriados.push(c!.id);
    const [forn] = await admin.db
      .insert(entidades)
      .values({
        contextoId: c!.id,
        tipo: "fornecedor",
        nome: `${prefixo} fornecedor fictício ${sufixo}`,
        chave: `${prefixo}-${sufixo}`,
        origem: "sistema",
        confirmacao: "verificado",
      })
      .returning();
    // Fatos com palavras periféricas ("prazo de entrega") e o que ele fornece (cabos de aço).
    await admin.db.insert(fatos).values([
      {
        contextoId: c!.id,
        entidadeId: forn!.id,
        atributo: "prazo_entrega",
        valor: { tipo: "prazo", valor: 6, unidade: "dias úteis" },
        valorTexto: "6 dias úteis",
        confirmacao: "verificado",
        origem: "sistema",
      },
      {
        contextoId: c!.id,
        entidadeId: forn!.id,
        atributo: "observacao",
        valor: { tipo: "texto", valor: "fornece cabos de aço" },
        valorTexto: "fornece cabos de aço",
        confirmacao: "verificado",
        origem: "sistema",
      },
    ]);
    await reindexarEntidades(admin.db as never, [forn!.id]);
    criados.push({
      id: c!.id,
      slug: c!.slug,
      nome: c!.nome,
      tipo: "empresa",
      ficticio: false,
      papel: "colaborador",
    });
  }
  const idColab = await criarUsuario("usuario_autorizado", []);
  await admin.db.insert(vinculosContexto).values({
    usuarioId: idColab,
    contextoId: criados[0]!.id,
    papel: "colaborador",
  });
  colaborador = {
    modo: "contexto",
    usuarioId: idColab,
    papel: "usuario_autorizado",
    contexto: criados[0]!,
    contextos: [criados[0]!],
    permissoes: permissoesEfetivas("usuario_autorizado", "colaborador"),
  };

  const slugs = ["nooo", "netviu", "vincis", "pessoal"];
  const idProp = await criarUsuario(
    "proprietario",
    slugs.map((slug) => ({ slug, papel: "administrador" as const })),
  );
  // Conversa Geral exige acesso transversal explícito (validado também pelo RLS).
  await admin.db
    .update(perfisPlataforma)
    .set({ acessoTransversal: true })
    .where(eq(perfisPlataforma.usuarioId, idProp));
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
  proprietario = {
    modo: "geral",
    usuarioId: idProp,
    papel: "proprietario",
    contexto: null,
    contextos: ctxs,
    permissoes,
  } as EscopoConversa;
});

after(async () => {
  for (const id of contextosCriados)
    await admin.db.delete(contextos).where(eq(contextos.id, id));
  await limpar();
});

describe("recuperação: registros existentes aparecem (cenário Home × Admin)", () => {
  test("listagem pura: a resposta inteira são os registros, pelo código (sem complemento do modelo)", async () => {
    const p = await turno(colaborador, "Mostre meus fornecedores.");
    assert.match(p.respostaDeterministica ?? "", /Pelos registros do Jardis/);
    assert.match(
      p.respostaDeterministica ?? "",
      new RegExp(`nucleo fornecedor fictício ${sufixo}`),
    );
    // Com resposta determinística a rota não chama o modelo (mesmo caminho dos registros e da ausência).
    assert.equal(
      (p.metadados as { conhecimento: { listagem?: string } }).conhecimento
        .listagem,
      "pura",
    );
    // Isolamento: o fornecedor do contexto sem vínculo nunca aparece.
    assert.doesNotMatch(
      p.respostaDeterministica ?? "",
      new RegExp(`alheio fornecedor fictício ${sufixo}`),
    );
  });

  test("listagem com pedido de análise: registros pelo código + modelo, com validação contra negação", async () => {
    const p = await turno(
      colaborador,
      "Quais fornecedores eu tenho e qual deles você recomenda priorizar?",
    );
    assert.equal(p.respostaDeterministica, null);
    assert.match(p.nota ?? "", /Pelos registros do Jardis/);
    assert.equal(
      (p.metadados as { conhecimento: { listagem?: string } }).conhecimento
        .listagem,
      "com_analise",
    );
    const nega = p.descartar.find((re) =>
      re.test("Não há registros de fornecedores no sistema."),
    );
    assert.ok(nega, "frase que nega os registros é descartada");
    assert.ok(
      !p.descartar.some((re) =>
        re.test("Não há registro do prazo de entrega desse fornecedor."),
      ),
      "lacuna específica é mantida",
    );
  });

  test("qualificador sem registro não lista fornecedores alheios ao pedido", async () => {
    const p = await turno(
      colaborador,
      "Quais são os fornecedores de parafusos?",
    );
    assert.doesNotMatch(p.nota ?? "", /Pelos registros do Jardis/);
    assert.doesNotMatch(
      enviado(p),
      new RegExp(`nucleo fornecedor fictício ${sufixo}`),
    );
  });

  test("qualificador exige casar com o próprio qualificador, não só com palavras periféricas", async () => {
    // "prazo"/"entrega" casam com o fornecedor de cabos; "embalagens" não: ele não é apresentado como tal.
    const errado = await turno(
      colaborador,
      "Qual o prazo de entrega do fornecedor de embalagens?",
    );
    assert.doesNotMatch(
      `${errado.respostaDeterministica ?? ""}\n${errado.nota ?? ""}\n${enviado(errado)}`,
      new RegExp(`nucleo fornecedor fictício ${sufixo}`),
    );
    const certo = await turno(
      colaborador,
      "Qual o prazo de entrega do fornecedor de cabos?",
    );
    assert.match(
      `${certo.respostaDeterministica ?? ""}\n${certo.nota ?? ""}\n${enviado(certo)}`,
      new RegExp(`nucleo fornecedor fictício ${sufixo}`),
    );
  });

  test("variações inéditas também mostram os registros", async () => {
    for (const t of ["Exiba os fornecedores.", "Quais são os fornecedores?"]) {
      const p = await turno(colaborador, t);
      assert.match(
        p.respostaDeterministica ?? "",
        /Pelos registros do Jardis/,
        t,
      );
    }
  });
});

describe("capacidades: pelo registro de agentes, sem criar tarefa", () => {
  test("pergunta sobre pesquisa responde o escopo real e não cria tarefa", async () => {
    const antes = await admin.db
      .select({ id: tarefas.id })
      .from(tarefas)
      .where(eq(tarefas.solicitanteId, proprietario.usuarioId));
    for (const t of [
      "Você tem acesso à internet?",
      "O que você consegue fazer?",
    ]) {
      const p = await turno(proprietario, t);
      assert.equal((p.metadados as { modo?: string }).modo, "capacidades", t);
      assert.match(p.respostaDeterministica ?? "", /pesquiso .*na internet/);
      assert.doesNotMatch(
        p.respostaDeterministica ?? "",
        /virá com os agentes/,
      );
      assert.equal(p.mensagens.length, 0, "não vai ao modelo");
    }
    // Com assunto, a pergunta é um pedido educado: pesquisa na conversa, sem tarefa.
    const pedido = await turno(
      proprietario,
      "Você consegue pesquisar fornecedores de baterias?",
    );
    assert.equal(pedido.pesquisar?.busca.produto, "baterias");
    const depois = await admin.db
      .select({ id: tarefas.id })
      .from(tarefas)
      .where(eq(tarefas.solicitanteId, proprietario.usuarioId));
    assert.equal(depois.length, antes.length, "nenhuma tarefa criada");
  });

  test("pedido educado só vira tarefa quando a tarefa é pedida", async () => {
    const semTarefa = await turno(
      proprietario,
      "Você pode levantar distribuidores de velas de ignição?",
    );
    assert.equal(semTarefa.respostaDeterministica, null, "segue na conversa");
    const p = await turno(
      proprietario,
      "Você pode criar uma tarefa para levantar distribuidores de velas de ignição?",
    );
    assert.equal((p.metadados as { modo?: string }).modo, "tarefa");
    const [t] = await admin.db
      .select({ id: tarefas.id, estado: tarefas.estado })
      .from(tarefas)
      .where(eq(tarefas.solicitanteId, proprietario.usuarioId));
    assert.ok(t, "tarefa criada");
    // Não executa (o executor não roda neste processo): cancela para não deixar pendência.
    await admin.db
      .update(tarefas)
      .set({ estado: "cancelada" })
      .where(eq(tarefas.id, t!.id));
  });

  test("pedido de ação externa recebe o aviso atualizado", async () => {
    const p = await turno(proprietario, "Envie um WhatsApp para o fornecedor.");
    const texto = `${p.respostaDeterministica ?? ""}${p.nota ?? ""}`;
    assert.match(texto, /Ainda não executo ações externas/);
    assert.match(texto, /pesquisar informações públicas/);
  });
});

describe("contexto de empresa ativo: só entra quando a mensagem é empresarial", () => {
  test("saudação e conversa casual não recebem a empresa do contexto", async () => {
    for (const t of [
      "Boa tarde, Jardis!",
      "Estou meio cansado hoje.",
      "Me conta uma curiosidade sobre polvos.",
    ]) {
      const p = await turno(colaborador, t);
      assert.doesNotMatch(
        enviado(p),
        new RegExp(`nucleo fictício ${sufixo}`),
        t,
      );
      assert.doesNotMatch(enviado(p), /Regras para assuntos das empresas/, t);
    }
  });

  test("consulta empresarial no mesmo contexto recebe a empresa e os registros", async () => {
    const p = await turno(
      colaborador,
      "Qual é o pedido mínimo dos fornecedores e qual deles é melhor?",
    );
    assert.match(enviado(p), new RegExp(`nucleo fictício ${sufixo}`));
  });
});

describe("conversa geral livre de regras de negócio e de 'nada encontrado'", () => {
  test("conhecimento geral, conteúdo e opinião", async () => {
    for (const t of [
      "Por que as folhas mudam de cor no outono?",
      "Escreva um convite para o aniversário do meu filho.",
      "O que acha de eu aprender a tocar violão?",
      "Me ajude a escrever um e-mail para um cliente sobre um atraso.",
    ]) {
      const p = await turno(proprietario, t);
      const tudo = enviado(p);
      assert.equal(p.respostaDeterministica, null, t);
      assert.doesNotMatch(tudo, /Regras para assuntos das empresas/, t);
      assert.doesNotMatch(tudo, /nada encontrado para esta mensagem/, t);
      assert.doesNotMatch(tudo, /Ecossistema autorizado/, t);
      assert.equal(
        (p.metadados as { conhecimento: { registrados: number } }).conhecimento
          .registrados,
        0,
        t,
      );
    }
  });

  test("consulta empresarial sem registro mantém o aviso ao modelo", async () => {
    const p = await turno(
      proprietario,
      "Qual o prazo de entrega do óleo 10W30?",
    );
    assert.match(enviado(p), /nada encontrado para esta mensagem/);
  });

  test("fato do proprietário sem registro: resposta do código preservada", async () => {
    const p = await turno(proprietario, "Qual é o meu restaurante preferido?");
    assert.match(
      p.respostaDeterministica ?? "",
      /Não encontrei nenhum registro/,
    );
  });
});
