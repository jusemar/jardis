// Projeção de BUSCA (derivada e reconstruível): um documento por entidade com nome, apelidos,
// identificadores, fatos atuais e nomes relacionados. Alimenta o BM25 (índice invertido em SQL),
// o tsvector (coluna gerada, dicionário portuguese) e, quando autorizado, o pgvector.
import { createHash } from "node:crypto";

import { and, eq, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { TransacaoJardis } from "@/db/connection";
import {
  documentosBusca,
  entidadeApelidos,
  entidades,
  fatos,
  indiceTermos,
  relacoes,
} from "@/db/schema";

import { ATRIBUTOS, ROTULO_DO_TIPO } from "../constants/tipos";
import { gerarEmbedding } from "./embeddings";
import { termosDeBusca } from "./texto";

const objeto = alias(entidades, "objeto");
const vizinho = alias(entidades, "vizinho");

/** Texto de busca de uma entidade (mesma entrada → mesmo texto: idempotente). */
export async function textoDeBusca(tx: TransacaoJardis, entidadeId: string) {
  const [e] = await tx
    .select()
    .from(entidades)
    .where(eq(entidades.id, entidadeId));
  if (!e) return null;
  const apelidos = await tx
    .select({ apelido: entidadeApelidos.apelido })
    .from(entidadeApelidos)
    .where(eq(entidadeApelidos.entidadeId, entidadeId));
  const atuais = await tx
    .select({
      atributo: fatos.atributo,
      valor: fatos.valorTexto,
      objeto: objeto.nome,
    })
    .from(fatos)
    .leftJoin(objeto, eq(objeto.id, fatos.objetoId))
    .where(
      and(eq(fatos.entidadeId, entidadeId), sql`${fatos.validoAte} is null`),
    )
    .orderBy(fatos.atributo);
  const vizinhos = await tx
    .selectDistinct({ nome: vizinho.nome })
    .from(relacoes)
    .innerJoin(
      vizinho,
      or(
        and(
          eq(relacoes.origemId, entidadeId),
          eq(vizinho.id, relacoes.destinoId),
        ),
        and(
          eq(relacoes.destinoId, entidadeId),
          eq(vizinho.id, relacoes.origemId),
        ),
      ),
    )
    .where(eq(relacoes.ativa, true));
  const partes = [
    ROTULO_DO_TIPO[e.tipo],
    e.nome,
    ...apelidos.map((a) => a.apelido).filter((a) => a !== e.nome),
    ...Object.values(e.identificadores),
    e.descricao,
    e.anotacoes,
    ...atuais.map(
      (f) =>
        `${ATRIBUTOS[f.atributo]?.rotulo ?? f.atributo}${f.objeto ? ` ${f.objeto}` : ""} ${f.valor}`,
    ),
    ...vizinhos.map((v) => v.nome).sort(),
  ];
  return { entidade: e, texto: partes.filter(Boolean).join("\n") };
}

/** Reindexa entidades (documento + termos BM25 + embedding opcional). Arquivadas saem do índice. */
export async function reindexarEntidades(tx: TransacaoJardis, ids: string[]) {
  for (const id of [...new Set(ids)]) {
    const doc = await textoDeBusca(tx, id);
    await tx.delete(indiceTermos).where(eq(indiceTermos.entidadeId, id));
    if (!doc || doc.entidade.situacao !== "ativa") {
      await tx
        .delete(documentosBusca)
        .where(eq(documentosBusca.entidadeId, id));
      continue;
    }
    const termos = termosDeBusca(doc.texto);
    const frequencias = new Map<string, number>();
    for (const t of termos) frequencias.set(t, (frequencias.get(t) ?? 0) + 1);
    const hash = createHash("sha256")
      .update(doc.texto)
      .digest("hex")
      .slice(0, 32);
    const embedding = await gerarEmbedding(doc.texto);
    await tx
      .insert(documentosBusca)
      .values({
        entidadeId: id,
        contextoId: doc.entidade.contextoId,
        texto: doc.texto,
        comprimento: Math.max(termos.length, 1),
        hash,
        embedding: embedding?.vetor ?? null,
        modeloEmbedding: embedding?.modelo ?? null,
      })
      .onConflictDoUpdate({
        target: documentosBusca.entidadeId,
        set: {
          texto: doc.texto,
          comprimento: Math.max(termos.length, 1),
          hash,
          embedding: embedding?.vetor ?? null,
          modeloEmbedding: embedding?.modelo ?? null,
          atualizadoEm: new Date(),
        },
      });
    if (frequencias.size)
      await tx.insert(indiceTermos).values(
        [...frequencias].map(([termo, frequencia]) => ({
          entidadeId: id,
          contextoId: doc.entidade.contextoId,
          termo,
          frequencia,
        })),
      );
  }
}

/** Vizinhos diretos no grafo (o nome deles faz parte do documento de busca). */
export async function vizinhosDe(tx: TransacaoJardis, ids: string[]) {
  if (!ids.length) return [];
  const linhas = await tx
    .select({ origem: relacoes.origemId, destino: relacoes.destinoId })
    .from(relacoes)
    .where(
      and(
        eq(relacoes.ativa, true),
        or(inArray(relacoes.origemId, ids), inArray(relacoes.destinoId, ids)),
      ),
    );
  return [...new Set(linhas.flatMap((l) => [l.origem, l.destino]))];
}
