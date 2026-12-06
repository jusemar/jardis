// Escrita do conhecimento oficial (PostgreSQL), SEMPRE por código e dentro de uma transação com
// escopo (RLS). Nada é sobrescrito: alterações encerram o fato anterior e criam outro (histórico),
// conflitos viram pendências e toda mudança entra no registro de alterações (fila de projeção).
import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import type { TransacaoJardis } from "@/db/connection";
import {
  alteracoesConhecimento,
  conflitosConhecimento,
  entidadeApelidos,
  entidades,
  fatos,
  relacoes,
  type ValorFato,
} from "@/db/schema";

import {
  ATRIBUTOS,
  FORCA_CONFIRMACAO,
  type TipoEntidade,
  type TipoRelacao,
} from "../constants/tipos";
import type { Proveniencia, ResultadoFato } from "../types/conhecimento";
import { chaveEntidade, nomeLimpo, normalizar } from "./texto";
import { formatarValor, valoresIguais } from "./validar";

const NULO = "00000000-0000-0000-0000-000000000000";

export async function registrarAlteracao(
  tx: TransacaoJardis,
  a: {
    contextoId: string;
    entidadeId: string | null;
    evento: string;
    detalhes: Record<string, unknown>;
    prov: Pick<Proveniencia, "origem" | "usuarioId">;
  },
) {
  await tx.insert(alteracoesConhecimento).values({
    contextoId: a.contextoId,
    entidadeId: a.entidadeId,
    evento: a.evento,
    detalhes: a.detalhes,
    origem: a.prov.origem,
    usuarioId: a.prov.usuarioId,
  });
}

async function tocarEntidade(tx: TransacaoJardis, id: string) {
  await tx
    .update(entidades)
    .set({ versao: sql`${entidades.versao} + 1`, atualizadoEm: new Date() })
    .where(eq(entidades.id, id));
}

export async function adicionarApelido(
  tx: TransacaoJardis,
  e: { id: string; contextoId: string },
  apelido: string,
) {
  const n = normalizar(apelido);
  if (!n) return;
  await tx
    .insert(entidadeApelidos)
    .values({
      entidadeId: e.id,
      contextoId: e.contextoId,
      apelido,
      apelidoNormalizado: n,
    })
    .onConflictDoNothing();
}

/** Cria a entidade (com o nome como apelido) se ela ainda não existir pela chave. */
export async function garantirEntidade(
  tx: TransacaoJardis,
  dados: {
    contextoId: string;
    tipo: TipoEntidade;
    nome: string;
    prov: Proveniencia;
  },
): Promise<{ id: string; nome: string; criada: boolean }> {
  const nome = nomeLimpo(dados.nome);
  const chave = chaveEntidade(dados.tipo, nome);
  const [existente] = await tx
    .select({ id: entidades.id, nome: entidades.nome })
    .from(entidades)
    .where(
      and(
        eq(entidades.contextoId, dados.contextoId),
        eq(entidades.tipo, dados.tipo),
        eq(entidades.chave, chave),
      ),
    );
  if (existente) return { ...existente, criada: false };
  const [nova] = await tx
    .insert(entidades)
    .values({
      contextoId: dados.contextoId,
      tipo: dados.tipo,
      nome,
      chave,
      origem: dados.prov.origem,
      confirmacao: dados.prov.confirmacao,
      criadoPor: dados.prov.usuarioId,
    })
    .returning({ id: entidades.id, nome: entidades.nome });
  await adicionarApelido(
    tx,
    { id: nova.id, contextoId: dados.contextoId },
    nome,
  );
  await registrarAlteracao(tx, {
    contextoId: dados.contextoId,
    entidadeId: nova.id,
    evento: "entidade_criada",
    detalhes: {
      tipo: dados.tipo,
      nome,
      confirmacao: dados.prov.confirmacao,
      contextoInferido: !!dados.prov.contextoInferido,
    },
    prov: dados.prov,
  });
  return { ...nova, criada: true };
}

/**
 * Renomeia uma entidade (auditado). Usado quando o nome era só o resumo de uma frase que foi atualizada.
 * Não renomeia se outro registro do mesmo tipo e contexto já tem esse nome.
 */
export async function renomearEntidade(
  tx: TransacaoJardis,
  ent: { id: string; contextoId: string; tipo: TipoEntidade; nome: string },
  novoNome: string,
  prov: Proveniencia,
): Promise<boolean> {
  const nome = nomeLimpo(novoNome);
  const chave = chaveEntidade(ent.tipo, nome);
  if (nome === ent.nome) return false;
  const [ocupada] = await tx
    .select({ id: entidades.id })
    .from(entidades)
    .where(
      and(
        eq(entidades.contextoId, ent.contextoId),
        eq(entidades.tipo, ent.tipo),
        eq(entidades.chave, chave),
      ),
    );
  if (ocupada) return false;
  await tx
    .update(entidades)
    .set({ nome, chave, versao: sql`${entidades.versao} + 1` })
    .where(eq(entidades.id, ent.id));
  await adicionarApelido(tx, { id: ent.id, contextoId: ent.contextoId }, nome);
  await registrarAlteracao(tx, {
    contextoId: ent.contextoId,
    entidadeId: ent.id,
    evento: "entidade_renomeada",
    detalhes: { de: ent.nome, para: nome },
    prov,
  });
  return true;
}

/** Relação tipada (idempotente: uma só relação ativa por origem+tipo+destino). */
export async function garantirRelacao(
  tx: TransacaoJardis,
  r: {
    contextoId: string;
    origemId: string;
    tipo: TipoRelacao;
    destinoId: string;
    prov: Proveniencia;
  },
) {
  const criada = await tx
    .insert(relacoes)
    .values({
      contextoId: r.contextoId,
      origemId: r.origemId,
      tipo: r.tipo,
      destinoId: r.destinoId,
      origem: r.prov.origem,
      confirmacao: r.prov.confirmacao,
    })
    .onConflictDoNothing()
    .returning({ id: relacoes.id });
  if (criada.length) {
    await registrarAlteracao(tx, {
      contextoId: r.contextoId,
      entidadeId: r.origemId,
      evento: "relacao_criada",
      detalhes: { tipo: r.tipo, destinoId: r.destinoId },
      prov: r.prov,
    });
    await registrarAlteracao(tx, {
      contextoId: r.contextoId,
      entidadeId: r.destinoId,
      evento: "relacao_recebida",
      detalhes: { tipo: r.tipo, origemId: r.origemId },
      prov: r.prov,
    });
  }
}

async function abrirConflito(
  tx: TransacaoJardis,
  c: {
    contextoId: string;
    entidadeId: string;
    objetoId: string | null;
    atributo: string;
    descricao: string;
    atual: ValorFato | null;
    proposto: ValorFato;
    prov: Proveniencia;
  },
) {
  const abertos = await tx
    .select({
      id: conflitosConhecimento.id,
      proposto: conflitosConhecimento.valorProposto,
    })
    .from(conflitosConhecimento)
    .where(
      and(
        eq(conflitosConhecimento.entidadeId, c.entidadeId),
        eq(conflitosConhecimento.atributo, c.atributo),
        eq(conflitosConhecimento.situacao, "aberto"),
        sql`coalesce(${conflitosConhecimento.objetoId}, ${NULO}::uuid) = coalesce(${c.objetoId}::uuid, ${NULO}::uuid)`,
      ),
    );
  if (abertos.some((a) => a.proposto && valoresIguais(a.proposto, c.proposto)))
    return;
  await tx.insert(conflitosConhecimento).values({
    contextoId: c.contextoId,
    entidadeId: c.entidadeId,
    objetoId: c.objetoId,
    atributo: c.atributo,
    descricao: c.descricao,
    valorAtual: c.atual,
    valorProposto: c.proposto,
    origem: c.prov.origem,
    confirmacao: c.prov.confirmacao,
    usuarioId: c.prov.usuarioId,
  });
  await registrarAlteracao(tx, {
    contextoId: c.contextoId,
    entidadeId: c.entidadeId,
    evento: "conflito_aberto",
    detalhes: {
      atributo: c.atributo,
      atual: c.atual,
      proposto: c.proposto,
      descricao: c.descricao,
    },
    prov: c.prov,
  });
}

/**
 * Registra UM fato. Regras determinísticas:
 * - sem valor atual → cria;  - mesmo valor → nada muda;
 * - valor diferente → substitui (encerra o anterior, cria o novo) SE a fonte não for mais fraca,
 *   o anterior declarado conferir e não houver correção do proprietário em jogo; senão → conflito.
 * - repetir o valor de um conflito aberto (pelo proprietário) confirma e resolve o conflito.
 */
export async function registrarFato(
  tx: TransacaoJardis,
  f: {
    contextoId: string;
    contextoNome: string;
    entidade: { id: string; nome: string };
    objeto?: { id: string; nome: string };
    atributo: string;
    valor: ValorFato;
    anteriorDeclarado?: ValorFato;
    prov: Proveniencia;
  },
): Promise<ResultadoFato> {
  const objetoId = f.objeto?.id ?? null;
  const base = {
    entidadeId: f.entidade.id,
    contexto: f.contextoNome,
    entidade: f.entidade.nome,
    objeto: f.objeto?.nome,
    atributo: ATRIBUTOS[f.atributo]?.rotulo ?? f.atributo,
    novo: formatarValor(f.valor),
  };
  const [atual] = await tx
    .select()
    .from(fatos)
    .where(
      and(
        eq(fatos.entidadeId, f.entidade.id),
        eq(fatos.atributo, f.atributo),
        sql`coalesce(${fatos.objetoId}, ${NULO}::uuid) = coalesce(${objetoId}::uuid, ${NULO}::uuid)`,
        sql`${fatos.validoAte} is null`,
      ),
    );

  const novoId = randomUUID();
  const inserir = () =>
    tx.insert(fatos).values({
      id: novoId,
      contextoId: f.contextoId,
      entidadeId: f.entidade.id,
      atributo: f.atributo,
      objetoId,
      valor: f.valor,
      valorTexto: formatarValor(f.valor),
      confirmacao: f.prov.confirmacao,
      origem: f.prov.origem,
      revisadoProprietario: !!f.prov.revisadoProprietario,
      usuarioId: f.prov.usuarioId,
      conversaId: f.prov.conversaId ?? null,
      evidencia: f.prov.evidencia.slice(0, 400),
    });

  if (!atual) {
    await inserir();
    await tocarEntidade(tx, f.entidade.id);
    await registrarAlteracao(tx, {
      contextoId: f.contextoId,
      entidadeId: f.entidade.id,
      evento: "fato_registrado",
      detalhes: {
        fatoId: novoId,
        atributo: f.atributo,
        objetoId,
        valor: f.valor,
        confirmacao: f.prov.confirmacao,
      },
      prov: f.prov,
    });
    return { ...base, acao: "criado", fatoId: novoId };
  }
  if (valoresIguais(atual.valor, f.valor))
    return { ...base, acao: "inalterado", fatoId: atual.id };

  // Conflito aberto com este mesmo valor + proprietário repetindo = confirmação.
  const ehProprietario = f.prov.confirmacao === "fornecido_proprietario";
  const conflitoConfirmado = ehProprietario
    ? (
        await tx
          .select({
            id: conflitosConhecimento.id,
            proposto: conflitosConhecimento.valorProposto,
          })
          .from(conflitosConhecimento)
          .where(
            and(
              eq(conflitosConhecimento.entidadeId, f.entidade.id),
              eq(conflitosConhecimento.atributo, f.atributo),
              eq(conflitosConhecimento.situacao, "aberto"),
            ),
          )
      ).find((c) => c.proposto && valoresIguais(c.proposto, f.valor))
    : undefined;

  const anterior = formatarValor(atual.valor);
  let motivoConflito: string | null = null;
  if (!conflitoConfirmado) {
    if (f.anteriorDeclarado && !valoresIguais(f.anteriorDeclarado, atual.valor))
      motivoConflito = `o valor anterior informado (${formatarValor(f.anteriorDeclarado)}) difere do registrado (${anterior})`;
    else if (
      FORCA_CONFIRMACAO[f.prov.confirmacao] <
      FORCA_CONFIRMACAO[atual.confirmacao]
    )
      motivoConflito = `a nova informação é menos confiável (${f.prov.confirmacao}) que a registrada (${atual.confirmacao})`;
    else if (
      atual.revisadoProprietario &&
      !ehProprietario &&
      f.prov.confirmacao !== "verificado"
    )
      motivoConflito = "o valor registrado foi corrigido pelo proprietário";
  }
  if (motivoConflito) {
    await abrirConflito(tx, {
      contextoId: f.contextoId,
      entidadeId: f.entidade.id,
      objetoId,
      atributo: f.atributo,
      descricao: `${base.atributo}${f.objeto ? ` de ${f.objeto.nome}` : ""} em ${f.entidade.nome}: ${motivoConflito}.`,
      atual: atual.valor,
      proposto: f.valor,
      prov: f.prov,
    });
    return { ...base, acao: "conflito", anterior, motivo: motivoConflito };
  }

  // Substituição com histórico: encerra o atual (aponta para o novo) e insere o novo.
  await tx
    .update(fatos)
    .set({
      validoAte: new Date(),
      substituidoPor: novoId,
      motivoEncerramento: "substituido",
    })
    .where(eq(fatos.id, atual.id));
  await inserir();
  await tocarEntidade(tx, f.entidade.id);
  if (conflitoConfirmado)
    await tx
      .update(conflitosConhecimento)
      .set({ situacao: "resolvido", resolvidoEm: new Date() })
      .where(eq(conflitosConhecimento.id, conflitoConfirmado.id));
  await registrarAlteracao(tx, {
    contextoId: f.contextoId,
    entidadeId: f.entidade.id,
    evento: "fato_atualizado",
    detalhes: {
      fatoId: novoId,
      anteriorId: atual.id,
      atributo: f.atributo,
      objetoId,
      anterior: atual.valor,
      novo: f.valor,
      confirmacao: f.prov.confirmacao,
      conflitoResolvido: conflitoConfirmado?.id,
    },
    prov: f.prov,
  });
  return { ...base, acao: "atualizado", anterior, fatoId: novoId };
}

/** Encerra um fato sem substituto (ex.: linha removida pelo proprietário no Obsidian). Histórico preservado. */
export async function encerrarFato(
  tx: TransacaoJardis,
  fatoId: string,
  motivo: string,
  prov: Proveniencia,
) {
  const [f] = await tx
    .update(fatos)
    .set({ validoAte: new Date(), motivoEncerramento: motivo })
    .where(and(eq(fatos.id, fatoId), sql`${fatos.validoAte} is null`))
    .returning();
  if (!f) return;
  await tocarEntidade(tx, f.entidadeId);
  await registrarAlteracao(tx, {
    contextoId: f.contextoId,
    entidadeId: f.entidadeId,
    evento: "fato_encerrado",
    detalhes: {
      fatoId,
      atributo: f.atributo,
      objetoId: f.objetoId,
      valor: f.valor,
      motivo,
    },
    prov,
  });
}

/**
 * INVALIDA uma entidade registrada por engano (empresa errada, interpretação errada): encerra os fatos
 * atuais, desativa as relações e arquiva a entidade (sai das consultas, do índice e do Obsidian).
 * Nada é apagado: histórico e auditoria registram o erro e a correção.
 */
export async function invalidarEntidade(
  tx: TransacaoJardis,
  ent: { id: string; contextoId: string; nome: string },
  motivo: string,
  prov: Proveniencia,
) {
  const abertos = await tx
    .select({ id: fatos.id })
    .from(fatos)
    .where(and(eq(fatos.entidadeId, ent.id), sql`${fatos.validoAte} is null`));
  for (const f of abertos) await encerrarFato(tx, f.id, motivo, prov);
  await tx
    .update(relacoes)
    .set({ ativa: false })
    .where(
      and(
        sql`(${relacoes.origemId} = ${ent.id} or ${relacoes.destinoId} = ${ent.id})`,
        eq(relacoes.ativa, true),
      ),
    );
  await tx
    .update(entidades)
    .set({
      situacao: "arquivada",
      versao: sql`${entidades.versao} + 1`,
      atualizadoEm: new Date(),
    })
    .where(eq(entidades.id, ent.id));
  await registrarAlteracao(tx, {
    contextoId: ent.contextoId,
    entidadeId: ent.id,
    evento: "entidade_invalidada",
    detalhes: { motivo, nome: ent.nome, fatosEncerrados: abertos.length },
    prov,
  });
}
