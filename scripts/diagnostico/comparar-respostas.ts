// Diagnóstico do NÚCLEO compartilhado (Home e Admin usam o mesmo /api/conversas/fluxo → prepararConhecimento → motor).
// Roda um roteiro de mensagens pelo mesmo caminho do servidor, com histórico de conversa, no banco jardis_testes e
// com dados fictícios, e grava as respostas REAIS do modelo local (para comparar versões do prompt/código).
// Uso: NODE_OPTIONS=--conditions=react-server npx tsx scripts/diagnostico/comparar-respostas.ts <saida.json> [voz]
// Comparação de versões do prompt com o MESMO modelo: JARDIS_DIAG_SISTEMA=<arquivo> substitui só as
// instruções fixas de sistema (o restante do turno — intenção, recuperação, blocos — é o mesmo).
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { config } from "dotenv";
import { eq, sql } from "drizzle-orm";

config({ path: ".env.local", quiet: true });
process.env.DATABASE_URL = process.env.DATABASE_URL_TESTES;
if (!process.env.DATABASE_URL?.includes("/jardis_testes"))
  throw new Error("Só no banco jardis_testes.");

const ROTEIRO: string[][] = [
  ["Oi Jardis, tudo bem?", "Hoje o dia foi corrido no trabalho."],
  ["Por que o céu é azul?", "E por que ele fica alaranjado no fim da tarde?"],
  ["Por que chove?", "E o granizo, como se forma?"],
  ["O que é uma API?", "Me dá um exemplo simples."],
  ["Como funciona um motor elétrico?"],
  [
    "Como posso organizar melhor meu dia?",
    "E se eu tiver muitas interrupções?",
  ],
  ["Explique a diferença entre memória RAM e armazenamento."],
  ["Quem foi Santos Dumont?"],
  ["O que é inflação?", "Explique melhor."],
  ["Me ajude a escrever um e-mail para um cliente avisando sobre um atraso."],
  [
    "Você consegue pesquisar informações atualizadas?",
    "Quais agentes você tem?",
    "O que você ainda não consegue fazer?",
  ],
  ["Você consegue ler páginas da internet?"],
  [
    "A Distribuidora Horizonte Fictícia fornece kits de transmissão para CG 160 à Nooo por R$ 95.",
  ],
  ["Quais fornecedores eu tenho?", "Qual o preço do kit de transmissão?"],
  ["Quais fornecedores estão registrados na Nooo?"],
  ["Mostre meus fornecedores."],
  [
    "Quero conversar sobre uma ideia de negócio.",
    "Pensei em vender capas de chuva para motoboys.",
  ],
  [
    "Tenho uma ideia de negócio: vender capas de chuva para motoboys. O que acha?",
  ],
  ["Qual é o meu projeto pessoal?"],
  ["Eu gostaria de aprender inglês."],
  ["Compare em uma tabela as vantagens de SSD e HD."],
];

async function main(saida: string, voz: boolean) {
  const { comEscopo } = await import("@/db/connection");
  const { contextos, conversas, perfisPlataforma, user, vinculosContexto } =
    await import("@/db/schema");
  const { permissoesEfetivas } =
    await import("@/features/autenticacao/lib/permissoes");
  const { prepararConhecimento } =
    await import("@/features/conversas/lib/conhecimento-turno");
  const { filtroDoTurno } =
    await import("@/features/conversas/lib/higiene-resposta");
  const { obterMotorPadrao } =
    await import("@/features/motores/lib/registro-motores");
  const { limparResposta } =
    await import("@/features/motores/lib/motor-openjarvis");
  const { opcoesGeracao } =
    await import("@/features/motores/lib/prompt-sistema");
  const { criarBanco } = await import("@/db/connection");
  const admin = criarBanco(process.env.DATABASE_URL_MIGRACOES_TESTES!);

  const id = `diag-${randomUUID()}`;
  await admin.db
    .insert(user)
    .values({
      id,
      name: "Diagnóstico Fictício",
      email: `${id}@exemplo.invalid`,
    });
  await admin.db
    .insert(perfisPlataforma)
    .values({ usuarioId: id, papel: "proprietario", acessoTransversal: true });
  const todos = await admin.db.select().from(contextos);
  for (const c of todos)
    await admin.db
      .insert(vinculosContexto)
      .values({ usuarioId: id, contextoId: c.id, papel: "administrador" });
  const ctxs = todos.map((c) => ({
    id: c.id,
    slug: c.slug,
    nome: c.nome,
    tipo: c.tipo,
    ficticio: c.ficticio,
    papel: "administrador" as const,
  }));
  const permissoes = new Set(
    permissoesEfetivas("proprietario", "administrador"),
  );
  permissoes.add("conversas:geral");
  const acesso = {
    modo: "geral" as const,
    usuarioId: id,
    papel: "proprietario" as const,
    contexto: null,
    contextos: ctxs,
    permissoes,
  };
  const escopo = { usuarioId: id, contextoId: null, modo: "geral" as const };
  const motor = obterMotorPadrao();
  const registros: unknown[] = [];
  try {
    for (const grupo of ROTEIRO) {
      const [conv] = await comEscopo(escopo, (tx) =>
        tx
          .insert(conversas)
          .values({ contextoId: null, usuarioId: id, titulo: "diagnóstico" })
          .returning(),
      );
      const historico: { papel: "usuario" | "assistente"; conteudo: string }[] =
        [];
      let entidadesAnteriores: string[] = [];
      for (const texto of grupo) {
        historico.push({ papel: "usuario", conteudo: texto });
        const t0 = Date.now();
        const preparo = await prepararConhecimento({
          acesso,
          escopo,
          conversaId: conv!.id,
          texto,
          modoVoz: voz,
          historicoMensagens: [...historico],
          entidadesAnteriores,
          anteriores: {
            registradas: [],
            fatos: [],
            consultadas: entidadesAnteriores,
          },
          opcoes: opcoesGeracao(voz),
          origem: voz ? "voz" : "texto",
          caracteres: texto.length,
          historico: historico.length,
          sinal: new AbortController().signal,
          liberar: () => undefined,
        } as never);
        if (
          process.env.JARDIS_DIAG_SISTEMA &&
          preparo.mensagens[0]?.papel === "sistema"
        )
          preparo.mensagens[0] = {
            papel: "sistema",
            conteudo: readFileSync(process.env.JARDIS_DIAG_SISTEMA, "utf8"),
          };
        let resposta = "";
        const emitir = (d: string) => (resposta += d);
        if (preparo.respostaDeterministica)
          emitir(preparo.respostaDeterministica);
        else {
          if (preparo.nota) emitir(`${preparo.nota}\n\n`);
          const filtro = filtroDoTurno(emitir, preparo);
          for await (const d of motor.conversarEmFluxo({
            mensagens: preparo.mensagens,
            sinal: new AbortController().signal,
            opcoes: opcoesGeracao(voz),
          }))
            filtro.adicionar(d);
          filtro.concluir();
          if (preparo.complemento) emitir(` ${preparo.complemento}`);
        }
        resposta = limparResposta(resposta);
        historico.push({ papel: "assistente", conteudo: resposta });
        const m = preparo.metadados as Record<string, unknown>;
        const c = m.conhecimento as
          { entidadeIds?: string[]; usado?: unknown[] } | undefined;
        entidadesAnteriores = c?.entidadeIds ?? [];
        const todo = preparo.mensagens.map((x) => x.conteudo).join("\n");
        registros.push({
          texto,
          ms: Date.now() - t0,
          deterministica: !!preparo.respostaDeterministica,
          intencoes: m.intencoes,
          modo: m.modo,
          empresarial: /Regras para assuntos das empresas/.test(todo),
          semRegistroNoPrompt: /nada encontrado para esta mensagem/.test(todo),
          usado: c?.usado,
          caracteresPrompt: preparo.mensagens.reduce(
            (s, x) => s + x.conteudo.length,
            0,
          ),
          resposta,
        });
        console.log(`\n>>> ${texto}\n${resposta.slice(0, 600)}`);
      }
    }
  } finally {
    writeFileSync(saida, JSON.stringify(registros, null, 2));
    // Remove tudo o que este usuário fictício gravou (entidades com fatos dele) e as tarefas (cascata do usuário).
    await admin.db
      .execute(sql`delete from entidades where id in (select entidade_id from fatos where usuario_id = ${id})
      or id in (select objeto_id from fatos where usuario_id = ${id})`);
    await admin.db.delete(user).where(eq(user.id, id));
    await admin.pool.end();
    process.exit(0);
  }
}

main(process.argv[2] ?? "diagnostico.json", process.argv[3] === "voz");
