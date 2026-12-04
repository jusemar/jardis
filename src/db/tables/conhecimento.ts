// Conhecimento oficial do Jardis (Etapa 11). O PostgreSQL é a FONTE ÚNICA: entidades, fatos com
// histórico e proveniência, relações tipadas (grafo), conflitos e o registro de alterações (também
// usado como fila de projeção). Markdown/Obsidian, BM25, tsvector e pgvector são projeções derivadas
// e reconstruíveis. Toda tabela tem contexto_id e RLS (migration 0005).
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

import { user } from "./autenticacao";
import { contextos } from "./contextos";
import { conversas } from "./conversas";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const tipoEntidade = pgEnum("tipo_entidade", [
  "fornecedor",
  "produto",
  "contato",
  "cotacao",
  "negociacao",
  "compra",
  "catalogo",
  "aprendizado",
  "procedimento",
  "pessoa",
  "conhecimento",
  "cliente",
  "servico",
]);
export const situacaoEntidade = pgEnum("situacao_entidade", [
  "ativa",
  "arquivada",
]);
export const origemConhecimento = pgEnum("origem_conhecimento", [
  "conversa",
  "obsidian",
  "agente",
  "sistema",
]);
export const confirmacaoConhecimento = pgEnum("confirmacao_conhecimento", [
  "fornecido_proprietario",
  "fornecido_usuario",
  "verificado",
  "terceiro",
  "nao_confirmado",
  "inferencia",
  "hipotese",
]);
export const situacaoConflito = pgEnum("situacao_conflito", [
  "aberto",
  "resolvido",
  "descartado",
]);

/** Valor tipado de um fato (dinheiro, quantidade, prazo, texto…). */
export type ValorFato = {
  tipo: "dinheiro" | "quantidade" | "prazo" | "texto" | "email" | "telefone";
  valor: number | string;
  moeda?: "BRL";
  unidade?: string;
};

export const entidades = pgTable(
  "entidades",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    tipo: tipoEntidade("tipo").notNull(),
    nome: text("nome").notNull(),
    /** Chave de identidade determinística (ver chaveEntidade): impede duplicatas. */
    chave: text("chave").notNull(),
    /** SKU, GTIN e outros identificadores externos. */
    identificadores: jsonb("identificadores")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    descricao: text("descricao").notNull().default(""),
    /** Texto livre do proprietário (seção "Anotações do proprietário" da nota). */
    anotacoes: text("anotacoes").notNull().default(""),
    situacao: situacaoEntidade("situacao").notNull().default("ativa"),
    versao: integer("versao").notNull().default(1),
    origem: origemConhecimento("origem").notNull(),
    confirmacao: confirmacaoConhecimento("confirmacao").notNull(),
    criadoPor: text("criado_por").references(() => user.id, {
      onDelete: "set null",
    }),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("entidades_chave_idx").on(t.contextoId, t.tipo, t.chave),
    index("entidades_contexto_tipo_idx").on(
      t.contextoId,
      t.tipo,
      t.atualizadoEm,
    ),
  ],
);

/** Nomes alternativos (o nome também entra aqui): base da identificação exata de menções. */
export const entidadeApelidos = pgTable(
  "entidade_apelidos",
  {
    entidadeId: uuid("entidade_id")
      .notNull()
      .references(() => entidades.id, { onDelete: "cascade" }),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    apelido: text("apelido").notNull(),
    apelidoNormalizado: text("apelido_normalizado").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.entidadeId, t.apelidoNormalizado] }),
    index("entidade_apelidos_busca_idx").on(t.contextoId, t.apelidoNormalizado),
  ],
);

/**
 * Fatos (atributos) com histórico: o valor ATUAL é o que tem valido_ate nulo. Uma alteração
 * encerra o fato anterior (valido_ate + substituido_por) e cria outro: nada é sobrescrito.
 */
export const fatos = pgTable(
  "fatos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    entidadeId: uuid("entidade_id")
      .notNull()
      .references(() => entidades.id, { onDelete: "cascade" }),
    atributo: text("atributo").notNull(),
    /** Entidade relacionada ao fato (ex.: o produto de um preço de fornecedor). */
    objetoId: uuid("objeto_id").references(() => entidades.id, {
      onDelete: "cascade",
    }),
    valor: jsonb("valor").$type<ValorFato>().notNull(),
    valorTexto: text("valor_texto").notNull(),
    confirmacao: confirmacaoConhecimento("confirmacao").notNull(),
    origem: origemConhecimento("origem").notNull(),
    /** Corrigido pelo proprietário (Obsidian ou conversa): só ele substitui sem esclarecimento. */
    revisadoProprietario: boolean("revisado_proprietario")
      .notNull()
      .default(false),
    validoDe: timestamp("valido_de", { withTimezone: true })
      .notNull()
      .defaultNow(),
    validoAte: timestamp("valido_ate", { withTimezone: true }),
    substituidoPor: uuid("substituido_por"),
    motivoEncerramento: text("motivo_encerramento"),
    usuarioId: text("usuario_id").references(() => user.id, {
      onDelete: "set null",
    }),
    conversaId: uuid("conversa_id").references(() => conversas.id, {
      onDelete: "set null",
    }),
    /** Trecho da fonte (mensagem do usuário ou linha da nota), sem credenciais. */
    evidencia: text("evidencia").notNull().default(""),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("fatos_atual_idx")
      .on(
        t.entidadeId,
        t.atributo,
        sql`coalesce(${t.objetoId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      )
      .where(sql`${t.validoAte} is null`),
    index("fatos_entidade_idx").on(t.entidadeId, t.criadoEm),
    index("fatos_objeto_idx").on(t.objetoId),
  ],
);

/** Relações tipadas entre entidades do MESMO contexto (o grafo de conhecimento). */
export const relacoes = pgTable(
  "relacoes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    origemId: uuid("origem_id")
      .notNull()
      .references(() => entidades.id, { onDelete: "cascade" }),
    tipo: text("tipo").notNull(),
    destinoId: uuid("destino_id")
      .notNull()
      .references(() => entidades.id, { onDelete: "cascade" }),
    ativa: boolean("ativa").notNull().default(true),
    origem: origemConhecimento("origem").notNull(),
    confirmacao: confirmacaoConhecimento("confirmacao").notNull(),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    encerradaEm: timestamp("encerrada_em", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("relacoes_ativa_idx")
      .on(t.origemId, t.tipo, t.destinoId)
      .where(sql`${t.ativa}`),
    index("relacoes_destino_idx").on(t.destinoId),
  ],
);

/** Conflitos que não puderam ser resolvidos com segurança: viram pedido de esclarecimento. */
export const conflitosConhecimento = pgTable(
  "conflitos_conhecimento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    entidadeId: uuid("entidade_id").references(() => entidades.id, {
      onDelete: "cascade",
    }),
    atributo: text("atributo"),
    objetoId: uuid("objeto_id"),
    descricao: text("descricao").notNull(),
    valorAtual: jsonb("valor_atual").$type<ValorFato | null>(),
    valorProposto: jsonb("valor_proposto").$type<ValorFato | null>(),
    origem: origemConhecimento("origem").notNull(),
    confirmacao: confirmacaoConhecimento("confirmacao"),
    situacao: situacaoConflito("situacao").notNull().default("aberto"),
    usuarioId: text("usuario_id").references(() => user.id, {
      onDelete: "set null",
    }),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvidoEm: timestamp("resolvido_em", { withTimezone: true }),
  },
  (t) => [index("conflitos_abertos_idx").on(t.contextoId, t.situacao)],
);

/**
 * Registro de alterações do conhecimento (histórico auditável) e fila de projeção para o
 * Obsidian (projetado_em nulo = pendente). Só inserção pelo papel da aplicação, exceto a marca de projeção.
 */
export const alteracoesConhecimento = pgTable(
  "alteracoes_conhecimento",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    entidadeId: uuid("entidade_id").references(() => entidades.id, {
      onDelete: "cascade",
    }),
    evento: text("evento").notNull(),
    detalhes: jsonb("detalhes")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    origem: origemConhecimento("origem").notNull(),
    usuarioId: text("usuario_id"),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    projetadoEm: timestamp("projetado_em", { withTimezone: true }),
  },
  (t) => [
    index("alteracoes_entidade_idx").on(t.entidadeId, t.criadoEm),
    index("alteracoes_pendentes_idx").on(t.projetadoEm),
  ],
);

/** Documento de busca por entidade (projeção): texto, tsvector (PostgreSQL FTS) e embedding opcional. */
export const documentosBusca = pgTable(
  "documentos_busca",
  {
    entidadeId: uuid("entidade_id")
      .primaryKey()
      .references(() => entidades.id, { onDelete: "cascade" }),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    texto: text("texto").notNull(),
    /** Número de termos (para a normalização de comprimento do BM25). */
    comprimento: integer("comprimento").notNull(),
    tsv: tsvector("tsv").generatedAlwaysAs(
      sql`to_tsvector('portuguese', texto)`,
    ),
    /** Busca semântica (pgvector): preenchido só quando um modelo de embeddings for autorizado. */
    embedding: vector("embedding", { dimensions: 768 }),
    modeloEmbedding: text("modelo_embedding"),
    hash: text("hash").notNull(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("documentos_busca_tsv_idx").using("gin", t.tsv),
    index("documentos_busca_contexto_idx").on(t.contextoId),
  ],
);

/** Índice invertido do BM25 (termos PT-BR já normalizados, sem palavras irrelevantes). */
export const indiceTermos = pgTable(
  "indice_termos",
  {
    entidadeId: uuid("entidade_id")
      .notNull()
      .references(() => entidades.id, { onDelete: "cascade" }),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    termo: text("termo").notNull(),
    frequencia: real("frequencia").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.entidadeId, t.termo] }),
    index("indice_termos_termo_idx").on(t.termo, t.contextoId),
  ],
);

/** Estado da projeção no Obsidian (hash do que o Jardis escreveu): detecta edições e evita ciclos. */
export const notasProjetadas = pgTable(
  "notas_projetadas",
  {
    entidadeId: uuid("entidade_id")
      .primaryKey()
      .references(() => entidades.id, { onDelete: "cascade" }),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    caminho: text("caminho").notNull(),
    hashArquivo: text("hash_arquivo").notNull(),
    /** Linhas da seção "Dados" como o Jardis escreveu (rótulo → valor), base da comparação. */
    dadosGerados: jsonb("dados_gerados")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    anotacoesGeradas: text("anotacoes_geradas").notNull().default(""),
    versaoEntidade: integer("versao_entidade").notNull(),
    /** Edição do proprietário que não pôde ser incorporada (aguarda correção). */
    pendencia: text("pendencia"),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("notas_projetadas_caminho_idx").on(t.caminho)],
);
