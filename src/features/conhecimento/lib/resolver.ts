// Resolução DETERMINÍSTICA de entidades: decide se um nome citado é uma entidade existente,
// uma nova ou se é ambíguo (então o Jardis pergunta). Ordem: chave exata → apelido exato →
// correspondência parcial por palavras distintivas (desempatada pelas relações, quando houver).
import { and, eq, inArray, sql } from "drizzle-orm";

import type { TransacaoJardis } from "@/db/connection";
import { entidadeApelidos, entidades, fatos, relacoes } from "@/db/schema";

import type { TipoEntidade } from "../constants/tipos";
import { chaveEntidade, normalizar, tokenizar } from "./texto";

export type EntidadeResumo = {
  id: string;
  contextoId: string;
  tipo: TipoEntidade;
  nome: string;
  chave: string;
};

export type Resolucao =
  | { tipo: "existente"; entidade: EntidadeResumo; parcial: boolean }
  | { tipo: "nova" }
  | { tipo: "ambigua"; candidatos: EntidadeResumo[] };

// Palavras genéricas de nomes de fornecedores: não identificam ninguém sozinhas.
const GENERICAS = new Set(
  "distribuidora distribuidor comercial comercio atacado atacadista fornecedor fornecedora loja industria importadora exportadora grupo casa central mega super ltda me epp eireli sa cia".split(
    " ",
  ),
);

function distintivas(nome: string) {
  return tokenizar(nome).filter((t) => !GENERICAS.has(t));
}

const COLUNAS = {
  id: entidades.id,
  contextoId: entidades.contextoId,
  tipo: entidades.tipo,
  nome: entidades.nome,
  chave: entidades.chave,
};

export async function resolverEntidade(
  tx: TransacaoJardis,
  alvo: { tipo: TipoEntidade; nome: string },
  contextoIds: string[],
): Promise<Resolucao> {
  if (!contextoIds.length) return { tipo: "nova" };
  const filtroBase = and(
    eq(entidades.tipo, alvo.tipo),
    eq(entidades.situacao, "ativa"),
    inArray(entidades.contextoId, contextoIds),
  );

  // 1) Chave exata.
  const chave = chaveEntidade(alvo.tipo, alvo.nome);
  const exatas = await tx
    .select(COLUNAS)
    .from(entidades)
    .where(and(filtroBase, eq(entidades.chave, chave)));
  if (exatas.length === 1)
    return { tipo: "existente", entidade: exatas[0], parcial: false };
  if (exatas.length > 1) return { tipo: "ambigua", candidatos: exatas };

  // 2) Apelido exato.
  const porApelido = await tx
    .selectDistinct(COLUNAS)
    .from(entidadeApelidos)
    .innerJoin(entidades, eq(entidades.id, entidadeApelidos.entidadeId))
    .where(
      and(
        filtroBase,
        eq(entidadeApelidos.apelidoNormalizado, normalizar(alvo.nome)),
      ),
    );
  if (porApelido.length === 1)
    return { tipo: "existente", entidade: porApelido[0], parcial: false };
  if (porApelido.length > 1) return { tipo: "ambigua", candidatos: porApelido };

  // 3) Parcial: todas as palavras distintivas citadas estão no nome/apelido da entidade.
  const citadas = distintivas(alvo.nome);
  if (!citadas.length) return { tipo: "nova" };
  const pista = `%${citadas.reduce((a, b) => (b.length > a.length ? b : a))}%`;
  const candidatos = await tx
    .selectDistinct({
      ...COLUNAS,
      apelido: entidadeApelidos.apelidoNormalizado,
    })
    .from(entidadeApelidos)
    .innerJoin(entidades, eq(entidades.id, entidadeApelidos.entidadeId))
    .where(
      and(
        filtroBase,
        sql`${entidadeApelidos.apelidoNormalizado} like ${pista}`,
      ),
    )
    .limit(50);
  const porId = new Map<string, EntidadeResumo>();
  for (const c of candidatos) {
    const tokens = new Set(
      alvo.tipo === "fornecedor"
        ? distintivas(c.apelido)
        : tokenizar(c.apelido),
    );
    if (citadas.every((t) => tokens.has(t))) {
      porId.set(c.id, {
        id: c.id,
        contextoId: c.contextoId,
        tipo: c.tipo,
        nome: c.nome,
        chave: c.chave,
      });
    }
  }
  const lista = [...porId.values()];
  if (lista.length === 1)
    return { tipo: "existente", entidade: lista[0], parcial: true };
  if (lista.length > 1) return { tipo: "ambigua", candidatos: lista };
  return { tipo: "nova" };
}

/**
 * Desempate de fornecedores homônimos pelo produto citado: fica o candidato que já tem
 * relação/fato com um produto compatível. Sem desempate seguro → continua ambíguo.
 */
export async function desempatarPorProduto(
  tx: TransacaoJardis,
  candidatos: EntidadeResumo[],
  produto: string | undefined,
): Promise<EntidadeResumo | null> {
  if (!produto || candidatos.length < 2) return null;
  const citadas = tokenizar(produto);
  const ids = candidatos.map((c) => c.id);
  const ligados = await tx
    .selectDistinct({ fornecedor: relacoes.origemId, produto: entidades.chave })
    .from(relacoes)
    .innerJoin(entidades, eq(entidades.id, relacoes.destinoId))
    .where(
      and(
        inArray(relacoes.origemId, ids),
        eq(relacoes.ativa, true),
        eq(relacoes.tipo, "fornece"),
      ),
    );
  const compativeis = new Set(
    ligados
      .filter((l) => citadas.every((t) => l.produto.split(" ").includes(t)))
      .map((l) => l.fornecedor),
  );
  const unicos = candidatos.filter((c) => compativeis.has(c.id));
  return unicos.length === 1 ? unicos[0] : null;
}

/** Produtos já ligados a um fornecedor (para resolver "o kit" pelo que ele fornece). */
export async function produtosDoFornecedor(
  tx: TransacaoJardis,
  fornecedorId: string,
) {
  return tx
    .selectDistinct(COLUNAS)
    .from(relacoes)
    .innerJoin(entidades, eq(entidades.id, relacoes.destinoId))
    .where(
      and(
        eq(relacoes.origemId, fornecedorId),
        eq(relacoes.ativa, true),
        eq(relacoes.tipo, "fornece"),
      ),
    );
}

/** Fatos atuais de uma entidade para um atributo (qualquer objeto). */
export async function fatosAtuaisDoAtributo(
  tx: TransacaoJardis,
  entidadeId: string,
  atributo: string,
) {
  return tx
    .select()
    .from(fatos)
    .where(
      and(
        eq(fatos.entidadeId, entidadeId),
        eq(fatos.atributo, atributo),
        sql`${fatos.validoAte} is null`,
      ),
    );
}
