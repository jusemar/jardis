// Contextos (ambiente pessoal e empresas), vínculos, papéis e delegações.
// O isolamento é aplicado por RLS (migration 0001) além do filtro no código.
import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./autenticacao";

/** Papel na PLATAFORMA. Visitante público = sem conta (não há linha). */
export const papelPlataforma = pgEnum("papel_plataforma", [
  "proprietario",
  "usuario_autorizado",
]);

/** Papel DENTRO de um contexto (empresa ou pessoal). */
export const papelContexto = pgEnum("papel_contexto", [
  "administrador",
  "colaborador",
]);

export const tipoContexto = pgEnum("tipo_contexto", ["pessoal", "empresa"]);

export const contextos = pgTable("contextos", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  nome: text("nome").notNull(),
  tipo: tipoContexto("tipo").notNull(),
  descricao: text("descricao").notNull().default(""),
  /** Contexto de demonstração com dados fictícios. */
  ficticio: boolean("ficticio").notNull().default(true),
  /** Dono de um contexto pessoal (nulo em empresas). */
  donoUsuarioId: text("dono_usuario_id").references(() => user.id, {
    onDelete: "set null",
  }),
  criadoEm: timestamp("criado_em", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const perfisPlataforma = pgTable("perfis_plataforma", {
  usuarioId: text("usuario_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  papel: papelPlataforma("papel").notNull(),
  ativo: boolean("ativo").notNull().default(true),
  /**
   * Autorização transversal EXPLÍCITA (Etapa 11): permite a conversa Geral, que consulta e registra
   * conhecimento em todos os contextos com vínculo ativo. Conferida também pelo RLS.
   */
  acessoTransversal: boolean("acesso_transversal").notNull().default(false),
  criadoEm: timestamp("criado_em", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const vinculosContexto = pgTable(
  "vinculos_contexto",
  {
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    papel: papelContexto("papel").notNull(),
    ativo: boolean("ativo").notNull().default(true),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.usuarioId, t.contextoId] }),
    index("vinculos_contexto_contexto_idx").on(t.contextoId),
  ],
);

/**
 * Delegação explícita entre contextos (ex.: Netviu presta marketing à Nooo).
 * Estrutura preparada; nenhuma regra de negócio a usa nesta etapa.
 */
export const delegacoes = pgTable(
  "delegacoes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    prestadorContextoId: uuid("prestador_contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    clienteContextoId: uuid("cliente_contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    /** Escopos permitidos, ex.: ["marketing:campanhas"]. Nunca "tudo". */
    escopos: text("escopos").array().notNull(),
    ativa: boolean("ativa").notNull().default(false),
    validaAte: timestamp("valida_ate", { withTimezone: true }),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("delegacoes_par_idx").on(
      t.prestadorContextoId,
      t.clienteContextoId,
    ),
  ],
);

export const contextosRelacoes = relations(contextos, ({ many }) => ({
  vinculos: many(vinculosContexto),
}));

export const vinculosRelacoes = relations(vinculosContexto, ({ one }) => ({
  contexto: one(contextos, {
    fields: [vinculosContexto.contextoId],
    references: [contextos.id],
  }),
  usuario: one(user, {
    fields: [vinculosContexto.usuarioId],
    references: [user.id],
  }),
}));
