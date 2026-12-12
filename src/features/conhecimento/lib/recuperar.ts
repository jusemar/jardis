// Recuperação AUTOMÁTICA do conhecimento para uma mensagem (sem o usuário pedir "consulte a memória").
// Combina: menção exata de entidade (nome/apelido), identificadores (SKU/GTIN), BM25 (índice invertido
// no PostgreSQL, PT-BR), tsvector (FTS do PostgreSQL), pgvector (se autorizado), consulta por tipo e
// vizinhos do grafo. Só entra no contexto do modelo o que passa nos limiares — a pontuação BM25 é usada
// apenas para ORDENAR e comparar candidatos da mesma consulta (nunca como probabilidade ou confiança).
import { and, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { TransacaoJardis } from "@/db/connection";
import {
  documentosBusca,
  entidadeApelidos,
  entidades,
  fatos,
  relacoes,
} from "@/db/schema";

import { ECOSSISTEMA } from "../constants/ecossistema";
import {
  ATRIBUTOS,
  type Confirmacao,
  PALAVRAS_DO_TIPO,
  ROTULO_CONFIRMACAO,
  ROTULO_DO_TIPO,
  type TipoEntidade,
} from "../constants/tipos";
import { embeddingsAtivos, gerarEmbedding } from "./embeddings";
import {
  contextosMencionados,
  frasesDe,
  pedeExplicacaoGeral,
} from "./interpretar";
import {
  cobreAPergunta,
  formatarData,
  ngramas,
  normalizar,
  termosDeBusca,
  tokenizar,
} from "./texto";
import { formatarValor } from "./validar";

export type ContextoRecuperacao = { id: string; slug: string; nome: string };

export type OpcoesRecuperacao = {
  /** Contextos que a operação pode ler (já autorizados no servidor e pelo RLS). */
  contextos: ContextoRecuperacao[];
  /** Entidades da mensagem anterior (continuidade: "e o prazo dela?"). */
  entidadesAnteriores?: string[];
  /** Restrição extra por tipo (agentes por delegação): contextoId → tipos permitidos. */
  tiposPermitidos?: Map<string, Set<TipoEntidade>>;
  limiteCaracteres?: number;
  /**
   * Inclui a data em que cada informação foi registrada e o valor anterior. Por padrão, só quando a
   * mensagem pergunta por histórico ou datas: a data de registro NÃO é vigência nem data de entrega,
   * e mostrá-la sem necessidade leva o modelo a confundir as duas.
   */
  detalharHistorico?: boolean;
};

const PEDE_HISTORICO =
  /\b(quando|data|datas|desde|atualizad\w*|atualizac\w*|vigen\w*|validade|historico|anterior|antes|mudou|mudaram|aumentou|subiu|baixou|caiu|variou|variacao|era|eram|ultima vez|recente)\b/;

/** A mensagem pede histórico ou datas das informações? */
export function pedeHistorico(texto: string) {
  return PEDE_HISTORICO.test(normalizar(texto));
}

export type ResultadoRecuperacao = {
  texto: string;
  entidades: Array<{
    id: string;
    nome: string;
    tipo: TipoEntidade;
    contexto: string;
    motivo: string;
  }>;
  diagnostico: {
    exatas: number;
    bm25: number;
    tsvector: number;
    vetorial: number;
    porTipo: number;
  };
};

const K1 = 1.2;
const B = 0.75;
const LIMIAR_RELATIVO_BM25 = 0.35; // candidato precisa de ≥ 35% da melhor pontuação DESTA consulta
const MAX_ENTIDADES = 5;

// Palavras de consulta que não ajudam a achar entidades (além das irrelevantes gerais).
const GENERICAS_CONSULTA = new Set(
  (
    "empresa melhor melhore condicao comercial futura futuro campanha informacao dado sabe registro conhecimento preco valor " +
    // Conjugações de verbos auxiliares/genéricos (ter, fazer, costumar, estar, ir): numa pergunta não
    // dizem o assunto ("o que eu FAÇO às quartas?", "TENHO algum hábito…?").
    "tenho temos tinha tinham tenha faco fazemos fazem fiz fizemos fazia faziam costumo costuma costumam costumamos costumava " +
    "estou estamos estive estava estavam vou vamos iria"
  ).split(" "),
);

/**
 * Palavras que só NOMEIAM uma categoria de registro ("produto", "fornecedor", "distribuidor", "cliente"…).
 * Não dizem o ASSUNTO da pergunta: casar só nelas não liga a mensagem a um registro (2026-12-11: "quais
 * são os distribuidores de produtos de informática em BH?" puxava um produto qualquer e uma orientação
 * do proprietário só pela palavra "produto"). A listagem por tipo continua na "consulta por tipo".
 */
export const PALAVRAS_DE_CATEGORIA = new Set(
  tokenizar((Object.values(PALAVRAS_DO_TIPO) as string[][]).flat().join(" ")),
);

type Candidato = {
  id: string;
  motivo: string;
  pontuacao?: number;
  termos?: string[];
};

async function mencoesExatas(
  tx: TransacaoJardis,
  texto: string,
  contextoIds: string[],
): Promise<Candidato[]> {
  const grams = ngramas(texto, 6).filter((g) => g.length >= 3);
  const codigos = normalizar(texto)
    .split(" ")
    .filter((t) => /\d/.test(t) && (/[a-z]/.test(t) || t.length >= 8));
  if (!grams.length && !codigos.length) return [];
  const porNome = grams.length
    ? await tx
        .selectDistinct({
          id: entidades.id,
          apelido: entidadeApelidos.apelidoNormalizado,
        })
        .from(entidadeApelidos)
        .innerJoin(entidades, eq(entidades.id, entidadeApelidos.entidadeId))
        .where(
          and(
            inArray(entidadeApelidos.contextoId, contextoIds),
            inArray(entidadeApelidos.apelidoNormalizado, grams),
            eq(entidades.situacao, "ativa"),
          ),
        )
    : [];
  // Um apelido contido em outro mais longo também citado não conta sozinho ("horizonte" ⊂ "distribuidora horizonte").
  const longos = porNome.map((p) => p.apelido);
  const exatas = porNome.filter(
    (p) => !longos.some((l) => l !== p.apelido && l.includes(p.apelido)),
  );
  const porCodigo = codigos.length
    ? await tx
        .select({ id: entidades.id })
        .from(entidades)
        .where(
          and(
            inArray(entidades.contextoId, contextoIds),
            eq(entidades.situacao, "ativa"),
            sql`exists (select 1 from jsonb_each_text(${entidades.identificadores}) i where lower(i.value) = any(${sql.param(codigos)}::text[]))`,
          ),
        )
    : [];
  return [
    ...exatas.map((e) => ({ id: e.id, motivo: "menção exata" })),
    ...porCodigo.map((e) => ({ id: e.id, motivo: "identificador (SKU/GTIN)" })),
  ];
}

/** BM25 (Okapi, IDF não negativo) calculado no PostgreSQL sobre o índice invertido PT-BR. */
async function bm25(
  tx: TransacaoJardis,
  termos: string[],
  contextoIds: string[],
): Promise<Candidato[]> {
  if (!termos.length) return [];
  const linhas = await tx.execute<{
    id: string;
    pontuacao: number;
    termos: string[];
    tipo: string;
  }>(sql`
    with docs as (select entidade_id, comprimento from documentos_busca where contexto_id = any(${sql.param(contextoIds)}::uuid[])),
         estat as (select count(*)::float as n, coalesce(avg(comprimento), 1)::float as media from docs),
         df as (select termo, count(*)::float as df from indice_termos
                 where termo = any(${sql.param(termos)}::text[]) and contexto_id = any(${sql.param(contextoIds)}::uuid[]) group by termo)
    select i.entidade_id as id,
           array_agg(distinct i.termo) as termos,
           (select tipo::text from entidades e where e.id = i.entidade_id) as tipo,
           sum(ln(1 + (estat.n - df.df + 0.5) / (df.df + 0.5))
               * (i.frequencia * ${K1 + 1}::float8) / (i.frequencia + ${K1}::float8 * (1 - ${B}::float8 + ${B}::float8 * d.comprimento / estat.media))) as pontuacao
      from indice_termos i
      join docs d on d.entidade_id = i.entidade_id
      join df on df.termo = i.termo
      cross join estat
     where i.termo = any(${sql.param(termos)}::text[]) and i.contexto_id = any(${sql.param(contextoIds)}::uuid[])
     group by i.entidade_id
     order by pontuacao desc
     limit 20`);
  return linhas.rows
    .filter(
      (l) =>
        !TIPOS_TEXTO_LIVRE.has(l.tipo) ||
        cobreAPergunta(
          l.termos.filter((t) => !TERMOS_DE_EMPRESA.has(t)).length,
          termos.filter((t) => !TERMOS_DE_EMPRESA.has(t)).length,
        ),
    )
    .map((l) => ({
      id: l.id,
      motivo: "BM25",
      pontuacao: Number(l.pontuacao),
      termos: l.termos,
    }));
}

// Notas de TEXTO LIVRE (frase do proprietário) têm muitas palavras comuns ("semana", "mês"…). Entram com
// dois termos de conteúdo em comum com a pergunta OU cobrindo metade dos termos de conteúdo dela (sem
// contar o nome da empresa): pergunta curta ("o que eu faço às quartas?") ainda encontra a nota, e uma
// palavra solta numa pergunta longa de outro assunto não a puxa.
const TIPOS_TEXTO_LIVRE = new Set([
  "conhecimento",
  "procedimento",
  "aprendizado",
]);
const TERMOS_DE_EMPRESA = new Set(
  Object.values(ECOSSISTEMA).flatMap((p) => p.apelidos.flatMap(tokenizar)),
);

/** PostgreSQL Full Text Search (tsvector, dicionário portuguese): candidatos complementares. */
async function tsvector(
  tx: TransacaoJardis,
  termos: string[],
  contextoIds: string[],
): Promise<Candidato[]> {
  const seguros = termos.filter((t) => /^[a-z0-9]+$/.test(t));
  if (!seguros.length) return [];
  const consulta = seguros.join(" | ");
  const linhas = await tx
    .select({ id: documentosBusca.entidadeId })
    .from(documentosBusca)
    .where(
      and(
        inArray(documentosBusca.contextoId, contextoIds),
        sql`${documentosBusca.tsv} @@ to_tsquery('portuguese', ${consulta})`,
      ),
    )
    .orderBy(
      sql`ts_rank_cd(${documentosBusca.tsv}, to_tsquery('portuguese', ${consulta})) desc`,
    )
    .limit(10);
  return linhas.map((l) => ({ id: l.id, motivo: "tsvector" }));
}

async function vetorial(
  tx: TransacaoJardis,
  texto: string,
  contextoIds: string[],
): Promise<Candidato[]> {
  if (!embeddingsAtivos()) return [];
  const e = await gerarEmbedding(texto);
  if (!e) return [];
  const linhas = await tx
    .select({ id: documentosBusca.entidadeId })
    .from(documentosBusca)
    .where(
      and(
        inArray(documentosBusca.contextoId, contextoIds),
        isNotNull(documentosBusca.embedding),
      ),
    )
    .orderBy(
      sql`${documentosBusca.embedding} <=> ${JSON.stringify(e.vetor)}::vector`,
    )
    .limit(5);
  return linhas.map((l) => ({ id: l.id, motivo: "semântica (pgvector)" }));
}

/**
 * Contextos a pesquisar: os citados na mensagem; senão, TODOS os autorizados (inclusive o pessoal).
 * Teste 13: o português omite o sujeito ("Tenho algum hábito na quarta?"), então exigir pronome de
 * primeira pessoa deixava o pessoal de fora. A separação continua garantida pelo RLS (só contextos
 * autorizados chegam aqui) e pela relevância: uma nota pessoal só entra se casar com a pergunta.
 */
export function contextosAlvo(texto: string, contextos: ContextoRecuperacao[]) {
  if (contextos.length === 1) return contextos;
  const citados = contextosMencionados(texto, contextos);
  return citados.length ? citados : contextos;
}

/** Qualificadores após a palavra do tipo ("fornecedor DE EMBALAGENS"), exceto nomes de empresa. */
export function qualificadoresDoTipo(
  texto: string,
  palavras: string[],
  contextos: ContextoRecuperacao[],
): string[] {
  const n = normalizar(texto);
  const empresas = new Set(
    contextos.flatMap((c) => [normalizar(c.slug), ...tokenizar(c.nome)]),
  );
  const re = new RegExp(
    `\\b(?:${palavras.join("|")})(?:e?s)?\\s+(?:de|do|da|dos|das|para)\\s+(\\w{3,})`,
    "g",
  );
  return [...n.matchAll(re)].map((m) => m[1]!).filter((q) => !empresas.has(q));
}

/** Há um qualificador após a palavra do tipo ("fornecedor de embalagens"), que não seja uma empresa? */
export function qualificadorSemRegistro(
  texto: string,
  palavras: string[],
  contextos: ContextoRecuperacao[],
): boolean {
  return qualificadoresDoTipo(texto, palavras, contextos).length > 0;
}

export async function recuperarConhecimento(
  tx: TransacaoJardis,
  texto: string,
  opcoes: OpcoesRecuperacao,
): Promise<ResultadoRecuperacao> {
  const vazio: ResultadoRecuperacao = {
    texto: "",
    entidades: [],
    diagnostico: { exatas: 0, bm25: 0, tsvector: 0, vetorial: 0, porTipo: 0 },
  };
  const todos = opcoes.contextos.map((c) => c.id);
  if (!todos.length) return vazio;
  const alvo = contextosAlvo(texto, opcoes.contextos).map((c) => c.id);
  const termos = [...new Set(termosDeBusca(texto))].filter(
    (t) => !GENERICAS_CONSULTA.has(t) && !PALAVRAS_DE_CATEGORIA.has(t),
  );

  // Menções exatas valem em qualquer contexto autorizado (nome citado = sinal forte).
  const exatas = await mencoesExatas(tx, texto, todos);
  const [lexicos, fts, vet] = await Promise.all([
    bm25(tx, termos, alvo),
    tsvector(tx, termos, alvo),
    vetorial(tx, texto, alvo),
  ]);

  // Fusão por posição (RRF) só para ordenar; o limiar de entrada é do BM25 desta consulta.
  const melhor = lexicos[0]?.pontuacao ?? 0;
  const rrf = new Map<string, number>();
  for (const lista of [lexicos, fts, vet])
    lista.forEach((c, i) => rrf.set(c.id, (rrf.get(c.id) ?? 0) + 1 / (60 + i)));
  const noBm25 = new Map(lexicos.map((c) => [c.id, c.pontuacao ?? 0]));
  const emFts = new Set(fts.map((c) => c.id));
  const emVet = new Set(vet.map((c) => c.id));
  const aprovados = [...rrf.keys()]
    .filter(
      (id) =>
        (noBm25.get(id) ?? 0) >= LIMIAR_RELATIVO_BM25 * melhor &&
        (noBm25.has(id) || (emFts.has(id) && emVet.has(id))),
    )
    // Empate no RRF (listas com ordens invertidas): desempata pela pontuação BM25.
    .sort((a, b) => {
      const d = (rrf.get(b) ?? 0) - (rrf.get(a) ?? 0);
      return Math.abs(d) > 1e-9
        ? d
        : (noBm25.get(b) ?? 0) - (noBm25.get(a) ?? 0);
    });

  // Qualificador do tipo ("fornecedor DE EMBALAGENS", "cliente DE CONSULTORIA"): sem menção exata, só
  // vale o candidato que casa com o próprio qualificador. Casar só "prazo"/"entrega" puxava um
  // fornecedor de outro produto e o 2B o apresentava como "o fornecedor de embalagens" (2026-12-06).
  const qualificadores = exatas.length
    ? []
    : (Object.values(PALAVRAS_DO_TIPO) as string[][]).flatMap((palavras) =>
        qualificadoresDoTipo(texto, palavras, opcoes.contextos).flatMap((q) =>
          termosDeBusca(q),
        ),
      );
  const termosPorId = new Map(lexicos.map((c) => [c.id, c.termos ?? []]));
  const casaQualificador = (id: string) =>
    !qualificadores.length ||
    (termosPorId.get(id) ?? []).some((t) => qualificadores.includes(t));

  const selecionados = new Map<string, string>();
  for (const e of exatas) selecionados.set(e.id, e.motivo);
  if (exatas.length) {
    // Com entidade citada, só entra o que tem ligação com ela no grafo (evita contaminação).
    const ligados = new Set(
      (
        await tx
          .select({ o: relacoes.origemId, d: relacoes.destinoId })
          .from(relacoes)
          .where(
            and(
              eq(relacoes.ativa, true),
              or(
                inArray(relacoes.origemId, [...selecionados.keys()]),
                inArray(relacoes.destinoId, [...selecionados.keys()]),
              ),
            ),
          )
      ).flatMap((r) => [r.o, r.d]),
    );
    for (const id of aprovados)
      if (ligados.has(id) && !selecionados.has(id))
        selecionados.set(id, "relacionada à entidade citada");
  } else {
    for (const id of aprovados)
      if (!selecionados.has(id) && casaQualificador(id))
        selecionados.set(id, noBm25.has(id) ? "BM25" : "tsvector + semântica");
  }

  // Consulta por tipo ("quais produtos/fornecedores…") quando há poucos resultados. Pedido de explicação
  // geral ("qual a diferença entre um distribuidor e um fabricante?") não lista registros (2026-12-11).
  let porTipo = 0;
  const tokens = new Set(tokenizar(texto));
  const frasesDoTexto = frasesDe(texto);
  const soExplicacao =
    frasesDoTexto.length > 0 && frasesDoTexto.every(pedeExplicacaoGeral);
  if (!soExplicacao)
    for (const [tipo, palavras] of Object.entries(PALAVRAS_DO_TIPO) as [
      TipoEntidade,
      string[],
    ][]) {
      if (selecionados.size >= 3 || !palavras.some((p) => tokens.has(p)))
        continue;
      // "Fornecedor DE EMBALAGENS" com qualificador específico que nada encontrou (sem BM25 nem menção):
      // listar todos os fornecedores contaminaria a resposta (o 2B atribuía o prazo de um fornecedor a
      // outro). Fica a ausência de registro. Nome de empresa não é qualificador ("fornecedores da Nooo").
      if (
        !exatas.length &&
        !aprovados.some(casaQualificador) &&
        qualificadorSemRegistro(texto, palavras, opcoes.contextos)
      )
        continue;
      const lista = await tx
        .select({ id: entidades.id })
        .from(entidades)
        .where(
          and(
            inArray(entidades.contextoId, alvo),
            eq(entidades.tipo, tipo),
            eq(entidades.situacao, "ativa"),
          ),
        )
        .orderBy(desc(entidades.atualizadoEm))
        .limit(6);
      for (const l of lista)
        if (!selecionados.has(l.id)) {
          selecionados.set(l.id, `consulta por tipo (${tipo})`);
          porTipo++;
        }
    }

  // Continuidade da conversa: sem nada novo, usa as entidades da mensagem anterior.
  if (!selecionados.size && opcoes.entidadesAnteriores?.length)
    for (const id of opcoes.entidadesAnteriores.slice(0, 3))
      selecionados.set(id, "continuação da conversa");

  const diagnostico = {
    exatas: exatas.length,
    bm25: lexicos.length,
    tsvector: fts.length,
    vetorial: vet.length,
    porTipo,
  };
  if (!selecionados.size) return { ...vazio, diagnostico };
  const ids = [...selecionados.keys()].slice(0, MAX_ENTIDADES + porTipo);
  const montado = await montarBlocos(tx, ids, {
    ...opcoes,
    detalharHistorico: opcoes.detalharHistorico ?? pedeHistorico(texto),
  });
  return {
    texto: montado.texto,
    entidades: montado.entidades.map((e) => ({
      ...e,
      motivo: selecionados.get(e.id) ?? "",
    })),
    diagnostico,
  };
}

const objeto = alias(entidades, "objeto");
const dono = alias(entidades, "dono");

/** Texto curto e autorizado com as entidades escolhidas, seus fatos atuais, valor anterior e relações. */
export async function montarBlocos(
  tx: TransacaoJardis,
  ids: string[],
  opcoes: OpcoesRecuperacao,
) {
  const nomes = new Map(opcoes.contextos.map((c) => [c.id, c.nome]));
  const permitido = (contextoId: string, tipo: TipoEntidade) =>
    !opcoes.tiposPermitidos ||
    !!opcoes.tiposPermitidos.get(contextoId)?.has(tipo);
  const linhasEntidades = (
    await tx
      .select()
      .from(entidades)
      .where(and(inArray(entidades.id, ids), eq(entidades.situacao, "ativa")))
  )
    .filter((e) => nomes.has(e.contextoId) && permitido(e.contextoId, e.tipo))
    // Mantém a ordem de relevância decidida pela recuperação (o banco devolve em qualquer ordem).
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  if (!linhasEntidades.length) return { texto: "", entidades: [] };
  const idsOk = linhasEntidades.map((e) => e.id);

  // Fatos atuais em que a entidade é o sujeito OU o objeto (preço do produto no fornecedor).
  const atuais = await tx
    .select({
      id: fatos.id,
      entidadeId: fatos.entidadeId,
      objetoId: fatos.objetoId,
      atributo: fatos.atributo,
      valor: fatos.valor,
      confirmacao: fatos.confirmacao,
      origem: fatos.origem,
      validoDe: fatos.validoDe,
      objeto: objeto.nome,
      dono: dono.nome,
      donoTipo: dono.tipo,
      donoContexto: dono.contextoId,
    })
    .from(fatos)
    .innerJoin(dono, eq(dono.id, fatos.entidadeId))
    .leftJoin(objeto, eq(objeto.id, fatos.objetoId))
    .where(
      and(
        sql`${fatos.validoAte} is null`,
        or(inArray(fatos.entidadeId, idsOk), inArray(fatos.objetoId, idsOk)),
      ),
    );
  const anteriores = await tx
    .select({
      substituidoPor: fatos.substituidoPor,
      valor: fatos.valor,
      validoAte: fatos.validoAte,
    })
    .from(fatos)
    .where(
      inArray(
        fatos.substituidoPor,
        atuais.length
          ? atuais.map((a) => a.id)
          : ["00000000-0000-0000-0000-000000000000"],
      ),
    );
  const anteriorDe = new Map(anteriores.map((a) => [a.substituidoPor!, a]));

  const descrever = (f: (typeof atuais)[number]) => {
    const def = ATRIBUTOS[f.atributo];
    let s = `${def?.rotulo ?? f.atributo} ${formatarValor(f.valor)}`;
    // Prazo comercial é uma DURAÇÃO contada a partir do pedido, nunca uma data de entrega.
    if (f.valor.tipo === "prazo") s += " após o pedido";
    const ant = anteriorDe.get(f.id);
    if (opcoes.detalharHistorico)
      s += ` (registrado no Jardis em ${formatarData(f.validoDe)}${ant ? `; valor anterior, já substituído: ${formatarValor(ant.valor)}` : ""})`;
    if (f.confirmacao !== "fornecido_proprietario")
      s += ` [${ROTULO_CONFIRMACAO[f.confirmacao as Confirmacao]}]`;
    const dias = (Date.now() - f.validoDe.getTime()) / 86_400_000;
    if (def?.desatualizaEmDias && dias > def.desatualizaEmDias)
      s += ` [possivelmente desatualizado: ${Math.round(dias)} dias]`;
    return s;
  };

  const blocos: string[] = [];
  // Cada fato aparece UMA vez (pelo id oficial). A condição de um produto num fornecedor é UM fato
  // visto por duas entidades: quando o produto também está na lista, ela fica no bloco do produto
  // (condições por fornecedor) e o fornecedor mostra só a relação.
  const noBlocoDoProduto = (f: (typeof atuais)[number]) =>
    !!f.objetoId && f.objetoId !== f.entidadeId && idsOk.includes(f.objetoId);
  for (const e of linhasEntidades) {
    const linhas = [
      `• [${nomes.get(e.contextoId)}] ${ROTULO_DO_TIPO[e.tipo]}: ${e.nome}`,
    ];
    const ids = Object.entries(e.identificadores).map(
      ([k, v]) => `${k.toUpperCase()} ${v}`,
    );
    if (ids.length) linhas.push(`  - Identificadores: ${ids.join(", ")}`);
    const proprios = atuais.filter((f) => f.entidadeId === e.id);
    const porObjeto = new Map<string, string[]>();
    const relacoes = new Set<string>();
    for (const f of proprios) {
      if (noBlocoDoProduto(f)) {
        relacoes.add(f.objeto!);
        continue;
      }
      const chave = f.objeto ?? "";
      porObjeto.set(chave, [...(porObjeto.get(chave) ?? []), descrever(f)]);
    }
    for (const [obj, itens] of porObjeto)
      linhas.push(`  - ${obj ? `${obj}: ` : ""}${itens.join(" · ")}`);
    for (const obj of relacoes)
      linhas.push(`  - Fornece: ${obj} (condições no bloco do produto)`);
    // Para produtos: fornecedores e condições (fatos de outras entidades que apontam para ele).
    const deOutros = atuais.filter(
      (f) =>
        f.objetoId === e.id &&
        f.entidadeId !== e.id &&
        permitido(f.donoContexto, f.donoTipo),
    );
    const porDono = new Map<string, string[]>();
    for (const f of deOutros)
      porDono.set(f.dono, [...(porDono.get(f.dono) ?? []), descrever(f)]);
    for (const [d, itens] of porDono)
      linhas.push(`  - ${d}: ${itens.join(" · ")}`);
    if (e.anotacoes.trim())
      linhas.push(
        `  - Anotações do proprietário: ${e.anotacoes.trim().slice(0, 300)}`,
      );
    if (linhas.length === 1)
      linhas.push("  - (sem dados comerciais registrados)");
    blocos.push(linhas.join("\n"));
  }
  // Limite de tamanho: corta entidades inteiras (nunca no meio de um bloco).
  const limite = opcoes.limiteCaracteres ?? 2400;
  const escolhidos: string[] = [];
  let total = 0;
  for (const b of blocos) {
    if (total + b.length > limite && escolhidos.length) break;
    escolhidos.push(b);
    total += b.length;
  }
  return {
    texto: escolhidos.join("\n"),
    entidades: linhasEntidades.slice(0, escolhidos.length).map((e) => ({
      id: e.id,
      nome: e.nome,
      tipo: e.tipo,
      contexto: nomes.get(e.contextoId) ?? "",
    })),
  };
}
