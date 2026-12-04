import "server-only";

// Projeção PostgreSQL → Obsidian (vault integrado do proprietário). Idempotente: a mesma versão gera
// a mesma nota. Nunca sobrescreve uma edição do proprietário ainda não incorporada (hash diferente
// do último escrito) nem uma nota com pendência. Guarda o hash do que escreveu (evita ciclos).
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { comEscopo, type TransacaoJardis } from "@/db/connection";
import {
  alteracoesConhecimento,
  conflitosConhecimento,
  contextos,
  delegacoes,
  entidadeApelidos,
  entidades,
  fatos,
  notasProjetadas,
  relacoes,
} from "@/db/schema";

import { ECOSSISTEMA } from "../constants/ecossistema";
import {
  ATRIBUTOS,
  type Confirmacao,
  PASTA_DO_TIPO,
  ROTULO_CONFIRMACAO,
  ROTULO_DO_TIPO,
  ROTULO_RELACAO,
  type TipoEntidade,
  type TipoRelacao,
} from "../constants/tipos";
import { formatarData } from "../lib/texto";
import { formatarValor } from "../lib/validar";
import {
  hashTexto,
  link,
  type LinkNota,
  nomeDeArquivo,
  renderizarNota,
  SEPARADOR_OBJETO,
} from "./formato";
import {
  escreverArquivo,
  lerArquivo,
  prepararVault,
  removerArquivo,
} from "./vault";

type Ctx = {
  id: string;
  slug: string;
  nome: string;
  tipo: "pessoal" | "empresa";
};

export function raizDoContexto(c: Pick<Ctx, "nome" | "tipo">) {
  return c.tipo === "pessoal" ? "Pessoal" : `Empresas/${nomeDeArquivo(c.nome)}`;
}
export function notaDoContexto(c: Pick<Ctx, "nome" | "tipo">): LinkNota {
  return {
    caminho: `${raizDoContexto(c)}/${nomeDeArquivo(c.nome)}.md`,
    nome: c.nome,
  };
}
export function caminhoCanonico(
  c: Pick<Ctx, "nome" | "tipo">,
  tipo: TipoEntidade,
  nome: string,
) {
  return `${raizDoContexto(c)}/${PASTA_DO_TIPO[tipo]}/${nomeDeArquivo(nome)}.md`;
}

/** O banco agindo como o PROPRIETÁRIO na conversa Geral (dono do vault integrado). */
export async function escopoDoProprietario() {
  const { obterBanco } = await import("@/db/connection");
  const r = await obterBanco().execute<{ id: string | null }>(
    sql`select jardis_proprietario_id() as id`,
  );
  const id = r.rows[0]?.id;
  return id
    ? { usuarioId: id, contextoId: null, modo: "geral" as const }
    : null;
}

async function carregarContextos(
  tx: TransacaoJardis,
): Promise<Map<string, Ctx>> {
  const linhas = await tx
    .select({
      id: contextos.id,
      slug: contextos.slug,
      nome: contextos.nome,
      tipo: contextos.tipo,
    })
    .from(contextos);
  return new Map(linhas.map((c) => [c.id, c]));
}

const CHAVE_VOLTA: Record<string, string> = {
  fornece: "fornecido_por",
  contrata: "contratado_por",
  contato_de: "contatos",
  cotacao_de: "cotacoes",
  referente_a: "referencias",
  relacionado: "relacionado",
};

const objeto = alias(entidades, "objeto");
const vizinho = alias(entidades, "vizinho");
const substituto = alias(fatos, "substituto");

async function caminhoDe(
  tx: TransacaoJardis,
  ctxs: Map<string, Ctx>,
  e: { id: string; contextoId: string; tipo: TipoEntidade; nome: string },
) {
  const [row] = await tx
    .select({ caminho: notasProjetadas.caminho })
    .from(notasProjetadas)
    .where(eq(notasProjetadas.entidadeId, e.id));
  return (
    row?.caminho ?? caminhoCanonico(ctxs.get(e.contextoId)!, e.tipo, e.nome)
  );
}

/** Projeta UMA entidade. Devolve o que aconteceu (para diagnóstico e testes). */
export async function projetarEntidade(
  tx: TransacaoJardis,
  vault: string,
  entidadeId: string,
  ctxs: Map<string, Ctx>,
): Promise<"escrita" | "igual" | "pulada" | "removida"> {
  const [e] = await tx
    .select()
    .from(entidades)
    .where(eq(entidades.id, entidadeId));
  const [row] = await tx
    .select()
    .from(notasProjetadas)
    .where(eq(notasProjetadas.entidadeId, entidadeId));
  if (row?.pendencia) return "pulada";
  if (row) {
    const noDisco = await lerArquivo(vault, row.caminho);
    // Edição do proprietário ainda não incorporada: a sincronização decide primeiro.
    if (noDisco !== null && hashTexto(noDisco) !== row.hashArquivo)
      return "pulada";
  }
  if (!e || e.situacao !== "ativa") {
    if (row) {
      await removerArquivo(vault, row.caminho);
      await tx
        .delete(notasProjetadas)
        .where(eq(notasProjetadas.entidadeId, entidadeId));
      return "removida";
    }
    return "igual";
  }
  const ctx = ctxs.get(e.contextoId)!;
  const apelidos = (
    await tx
      .select({ a: entidadeApelidos.apelido })
      .from(entidadeApelidos)
      .where(eq(entidadeApelidos.entidadeId, e.id))
  ).map((x) => x.a);

  const atuais = await tx
    .select({
      atributo: fatos.atributo,
      valor: fatos.valor,
      confirmacao: fatos.confirmacao,
      origem: fatos.origem,
      validoDe: fatos.validoDe,
      revisado: fatos.revisadoProprietario,
      objeto: objeto.nome,
    })
    .from(fatos)
    .leftJoin(objeto, eq(objeto.id, fatos.objetoId))
    .where(and(eq(fatos.entidadeId, e.id), isNull(fatos.validoAte)))
    .orderBy(asc(objeto.nome), asc(fatos.atributo));
  const rotulo = (atributo: string, obj: string | null) =>
    `${obj ? `${obj}${SEPARADOR_OBJETO}` : ""}${ATRIBUTOS[atributo]?.rotulo ?? atributo}`;
  const dados = atuais.map((f) => ({
    rotulo: rotulo(f.atributo, f.objeto),
    valor: formatarValor(f.valor),
  }));
  const proveniencia = atuais.map(
    (f) =>
      `${rotulo(f.atributo, f.objeto)}: ${ROTULO_CONFIRMACAO[f.confirmacao as Confirmacao]} · ${f.origem}${f.revisado ? " · corrigido pelo proprietário" : ""} · ${formatarData(f.validoDe)}`,
  );

  // Relações nos dois sentidos (com o caminho real da outra nota).
  const rels = await tx
    .select({ tipo: relacoes.tipo, origemId: relacoes.origemId, v: vizinho })
    .from(relacoes)
    .innerJoin(
      vizinho,
      or(
        and(eq(relacoes.origemId, e.id), eq(vizinho.id, relacoes.destinoId)),
        and(eq(relacoes.destinoId, e.id), eq(vizinho.id, relacoes.origemId)),
      ),
    )
    .where(and(eq(relacoes.ativa, true), eq(vizinho.situacao, "ativa")))
    .orderBy(asc(vizinho.nome));
  // Ofertas de fornecedores para este produto (fatos de outras entidades que apontam para ele).
  const ofertas = await tx
    .select({
      dono: fatos.entidadeId,
      atributo: fatos.atributo,
      valor: fatos.valor,
    })
    .from(fatos)
    .where(and(eq(fatos.objetoId, e.id), isNull(fatos.validoAte)));
  const relacoesNota = [];
  for (const r of rels) {
    const ida = r.origemId === e.id;
    const rot = ROTULO_RELACAO[r.tipo as TipoRelacao] ?? {
      ida: r.tipo,
      volta: r.tipo,
    };
    const detalhe = !ida
      ? ofertas
          .filter((o) => o.dono === r.v.id)
          .map(
            (o) =>
              `${ATRIBUTOS[o.atributo]?.rotulo ?? o.atributo} ${formatarValor(o.valor)}`,
          )
          .join(" · ")
      : undefined;
    relacoesNota.push({
      rotulo: ida ? rot.ida : rot.volta,
      chave: ida ? r.tipo : (CHAVE_VOLTA[r.tipo] ?? r.tipo),
      alvo: { caminho: await caminhoDe(tx, ctxs, r.v), nome: r.v.nome },
      ...(detalhe && { detalhe }),
    });
  }

  const encerrados = await tx
    .select({
      atributo: fatos.atributo,
      valor: fatos.valor,
      validoAte: fatos.validoAte,
      motivo: fatos.motivoEncerramento,
      novo: substituto.valor,
      origemNovo: substituto.origem,
      objeto: objeto.nome,
    })
    .from(fatos)
    .leftJoin(substituto, eq(substituto.id, fatos.substituidoPor))
    .leftJoin(objeto, eq(objeto.id, fatos.objetoId))
    .where(and(eq(fatos.entidadeId, e.id), isNotNull(fatos.validoAte)))
    .orderBy(desc(fatos.validoAte))
    .limit(15);
  const historico = encerrados.map(
    (h) =>
      `${formatarData(h.validoAte!)} — ${rotulo(h.atributo, h.objeto)}: ${formatarValor(h.valor)} → ${h.novo ? `${formatarValor(h.novo)} (${h.origemNovo})` : `removido (${h.motivo ?? "encerrado"})`}`,
  );
  historico.push(
    `${formatarData(e.criadoEm)} — criado (${e.origem}, ${ROTULO_CONFIRMACAO[e.confirmacao as Confirmacao]})`,
  );

  // Caminho canônico pelo nome; se outra entidade já usa o mesmo arquivo, desambígua com o id.
  let destino = caminhoCanonico(ctx, e.tipo, e.nome);
  const [ocupado] = await tx
    .select({ id: notasProjetadas.entidadeId })
    .from(notasProjetadas)
    .where(
      and(
        eq(notasProjetadas.caminho, destino),
        sql`${notasProjetadas.entidadeId} <> ${e.id}`,
      ),
    );
  if (ocupado) destino = destino.replace(/\.md$/, ` (${e.id.slice(0, 6)}).md`);
  const { conteudo, dados: dadosGerados } = renderizarNota({
    id: e.id,
    tipo: e.tipo,
    rotuloTipo: ROTULO_DO_TIPO[e.tipo],
    contexto: { slug: ctx.slug, nome: ctx.nome },
    nome: e.nome,
    apelidos,
    identificadores: e.identificadores,
    versao: e.versao,
    atualizadoEm: e.atualizadoEm,
    origem: e.origem,
    confirmacao: e.confirmacao,
    empresa: notaDoContexto(ctx),
    dados,
    relacoes: relacoesNota,
    proveniencia,
    historico,
    anotacoes: e.anotacoes,
  });
  const hash = hashTexto(conteudo);
  if (row && row.caminho === destino && row.hashArquivo === hash)
    return "igual";
  await escreverArquivo(vault, destino, conteudo);
  if (row && row.caminho !== destino) await removerArquivo(vault, row.caminho); // renomeada no banco
  const valores = {
    caminho: destino,
    hashArquivo: hash,
    dadosGerados,
    anotacoesGeradas: e.anotacoes.trim(),
    versaoEntidade: e.versao,
    pendencia: null,
    atualizadoEm: new Date(),
  };
  await tx
    .insert(notasProjetadas)
    .values({ entidadeId: e.id, contextoId: e.contextoId, ...valores })
    .onConflictDoUpdate({ target: notasProjetadas.entidadeId, set: valores });
  return "escrita";
}

/** Notas de navegação (regeneradas sempre): Ecossistema, empresa/pessoal, pendências e leia-me. */
async function projetarNavegacao(
  tx: TransacaoJardis,
  vault: string,
  ctxs: Map<string, Ctx>,
) {
  const lista = [...ctxs.values()].sort((a, b) =>
    a.tipo === b.tipo
      ? a.nome.localeCompare(b.nome)
      : a.tipo === "pessoal"
        ? 1
        : -1,
  );
  const porSlug = new Map(lista.map((c) => [c.slug, c]));
  const delegs = await tx
    .select()
    .from(delegacoes)
    .where(eq(delegacoes.ativa, true));
  const eco = [
    "---",
    "tipo: ecossistema",
    "gerado_por: jardis",
    "---",
    "",
    "# Ecossistema do proprietário",
    "",
    "> [!info] Nota de navegação gerada pelo Jardis (não edite: ela é refeita automaticamente).",
    "> Abra a **visão de grafo** (Ctrl+G) para ver empresas, fornecedores, produtos e relações. Cores: Nooo laranja, Netviu azul, Vincis verde, Jaaa vermelho, Pessoal roxo.",
    "",
    "## Contextos",
    ...lista.map(
      (c) =>
        `- ${link(notaDoContexto(c))} — ${ECOSSISTEMA[c.slug]?.descricao ?? ""}`,
    ),
    "",
    "## Relações entre empresas (diretriz do ecossistema)",
  ];
  for (const c of lista)
    for (const s of ECOSSISTEMA[c.slug]?.servicos ?? [])
      eco.push(
        `- ${link(notaDoContexto(c))} — ${s.descricao}: ${s.destinos
          .map((d) => porSlug.get(d))
          .filter(Boolean)
          .map((d) => link(notaDoContexto(d!)))
          .join(", ")}`,
      );
  if (delegs.length) {
    eco.push("", "## Delegações formais (com escopos)");
    for (const d of delegs) {
      const p = ctxs.get(d.prestadorContextoId);
      const cl = ctxs.get(d.clienteContextoId);
      if (p && cl)
        eco.push(
          `- ${link(notaDoContexto(p))} → ${link(notaDoContexto(cl))}: ${d.escopos.join(", ")}`,
        );
    }
  }
  eco.push(
    "",
    "## Organização",
    "- [[_Jardis/Pendências|Pendências e conflitos]]",
    "",
  );
  await escreverSeMudou(vault, "Ecossistema.md", eco.join("\n"));

  for (const c of lista) {
    const ents = await tx
      .select({
        id: entidades.id,
        contextoId: entidades.contextoId,
        tipo: entidades.tipo,
        nome: entidades.nome,
      })
      .from(entidades)
      .where(
        and(eq(entidades.contextoId, c.id), eq(entidades.situacao, "ativa")),
      )
      .orderBy(asc(entidades.tipo), asc(entidades.nome));
    const linhas = [
      "---",
      `tipo: ${c.tipo === "pessoal" ? "pessoal" : "empresa"}`,
      `empresa: ${c.slug}`,
      "gerado_por: jardis",
      "---",
      "",
      `# ${c.nome}`,
      "",
      `> [!info] ${ECOSSISTEMA[c.slug]?.descricao ?? ""}. Nota de navegação gerada pelo Jardis.`,
      "",
      `- Ecossistema: [[Ecossistema]]`,
    ];
    for (const s of ECOSSISTEMA[c.slug]?.servicos ?? [])
      linhas.push(
        `- ${s.descricao}: ${s.destinos
          .map((d) => porSlug.get(d))
          .filter((d) => d && d.id !== c.id)
          .map((d) => link(notaDoContexto(d!)))
          .join(", ")}`,
      );
    let tipoAtual = "";
    for (const en of ents) {
      if (en.tipo !== tipoAtual) {
        tipoAtual = en.tipo;
        linhas.push("", `## ${PASTA_DO_TIPO[en.tipo]}`);
      }
      linhas.push(
        `- ${link({ caminho: await caminhoDe(tx, ctxs, en), nome: en.nome })}`,
      );
    }
    if (!ents.length)
      linhas.push("", "_Nenhum conhecimento registrado ainda._");
    await escreverSeMudou(
      vault,
      notaDoContexto(c).caminho,
      linhas.join("\n") + "\n",
    );
  }

  const conflitos = await tx
    .select({
      descricao: conflitosConhecimento.descricao,
      criadoEm: conflitosConhecimento.criadoEm,
      ctx: conflitosConhecimento.contextoId,
    })
    .from(conflitosConhecimento)
    .where(eq(conflitosConhecimento.situacao, "aberto"))
    .orderBy(desc(conflitosConhecimento.criadoEm))
    .limit(100);
  const pend = await tx
    .select({
      caminho: notasProjetadas.caminho,
      pendencia: notasProjetadas.pendencia,
    })
    .from(notasProjetadas)
    .where(isNotNull(notasProjetadas.pendencia));
  const pagina = [
    "---",
    "tipo: pendencias",
    "gerado_por: jardis",
    "---",
    "",
    "# Pendências do conhecimento",
    "",
    "> [!info] Gerada pelo Jardis. Conflitos são resolvidos informando o valor correto na conversa ou corrigindo a nota.",
    "",
    "## Conflitos aguardando esclarecimento",
    ...(conflitos.length
      ? conflitos.map(
          (c) =>
            `- ${formatarData(c.criadoEm)} · ${ctxs.get(c.ctx)?.nome}: ${c.descricao}`,
        )
      : ["- Nenhum."]),
    "",
    "## Edições no Obsidian não incorporadas",
    ...(pend.length
      ? pend.map(
          (p) =>
            `- ${link({ caminho: p.caminho, nome: p.caminho.split("/").pop()!.replace(/\.md$/, "") })}: ${p.pendencia}`,
        )
      : ["- Nenhuma."]),
    ...pendenciasExtras.map((p) => `- ${p}`),
    "",
  ];
  await escreverSeMudou(vault, "_Jardis/Pendências.md", pagina.join("\n"));
  await escreverSeMudou(
    vault,
    "LEIA-ME.md",
    [
      "# Conhecimento do Jardis (vault integrado do proprietário)",
      "",
      "- Este vault é uma **projeção** do conhecimento oficial do Jardis (PostgreSQL), mantida automaticamente.",
      "- É **exclusivo do proprietário**: reúne todas as empresas. Outros usuários nunca recebem este vault (o Obsidian não tem controle de acesso); para eles há exportação por empresa.",
      "- Comece por [[Ecossistema]] e pela visão de grafo (Ctrl+G).",
      "- Você pode corrigir valores na seção **Dados** das notas, escrever em **Anotações do proprietário**, criar uma nota nova dentro de uma pasta de tipo (ex.: `Empresas/Nooo/Fornecedores/`) ou apagar uma nota para arquivá-la. O Jardis incorpora em até ~20 s com o servidor ligado.",
      "- Notas de navegação (Ecossistema, empresas, pendências e este arquivo) são refeitas pelo Jardis: não as edite.",
      "",
    ].join("\n"),
  );
}

/** Mensagens de pendência que não pertencem a uma nota projetada (ex.: nota nova duplicada). */
const pendenciasExtras: string[] = [];
export function definirPendenciasExtras(lista: string[]) {
  pendenciasExtras.splice(0, pendenciasExtras.length, ...lista);
}

async function escreverSeMudou(vault: string, rel: string, conteudo: string) {
  if ((await lerArquivo(vault, rel)) === conteudo) return;
  await escreverArquivo(vault, rel, conteudo);
}

/**
 * Projeta as entidades com alterações pendentes (fila = alteracoes_conhecimento.projetado_em nulo)
 * e refaz as notas de navegação. Roda como o proprietário (vault integrado exclusivo dele).
 */
export async function projetarPendentes(
  vault: string,
  opcoes?: { todas?: boolean },
) {
  const escopo = await escopoDoProprietario();
  if (!escopo) return { entidades: 0 };
  await prepararVault(vault);
  return comEscopo(escopo, async (tx) => {
    const ctxs = await carregarContextos(tx);
    const [{ maximo }] = await tx
      .select({
        maximo: sql<number>`coalesce(max(${alteracoesConhecimento.id}), 0)`,
      })
      .from(alteracoesConhecimento);
    const alvo = opcoes?.todas
      ? (await tx.select({ id: entidades.id }).from(entidades)).map((x) => x.id)
      : (
          await tx
            .selectDistinct({ id: alteracoesConhecimento.entidadeId })
            .from(alteracoesConhecimento)
            .where(
              and(
                isNull(alteracoesConhecimento.projetadoEm),
                isNotNull(alteracoesConhecimento.entidadeId),
              ),
            )
        ).map((x) => x.id!);
    // Vizinhos também mudam (links e ofertas aparecem nas duas notas).
    const vizinhos = alvo.length
      ? (
          await tx
            .select({ o: relacoes.origemId, d: relacoes.destinoId })
            .from(relacoes)
            .where(
              or(
                inArray(relacoes.origemId, alvo),
                inArray(relacoes.destinoId, alvo),
              ),
            )
        ).flatMap((r) => [r.o, r.d])
      : [];
    const todos = [...new Set([...alvo, ...vizinhos])];
    for (const id of todos) await projetarEntidade(tx, vault, id, ctxs);
    await projetarNavegacao(tx, vault, ctxs);
    await tx
      .update(alteracoesConhecimento)
      .set({ projetadoEm: new Date() })
      .where(
        and(
          isNull(alteracoesConhecimento.projetadoEm),
          lte(alteracoesConhecimento.id, Number(maximo)),
        ),
      );
    return { entidades: todos.length };
  });
}
