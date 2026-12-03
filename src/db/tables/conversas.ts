// Conversas e mensagens: histórico persistido no PostgreSQL (fonte canônica).
// Cada linha carrega o contexto (ou nulo = Geral); o RLS impede leitura fora do escopo ativo.
import { relations } from "drizzle-orm";
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./autenticacao";
import { contextos } from "./contextos";

export const papelMensagem = pgEnum("papel_mensagem", [
  "usuario",
  "assistente",
]);
export const origemMensagem = pgEnum("origem_mensagem", ["texto", "voz"]);
export const estadoMensagem = pgEnum("estado_mensagem", [
  "concluida",
  "erro",
  "interrompida",
]);

export const conversas = pgTable(
  "conversas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Nulo = conversa Geral (integrada): atravessa os contextos autorizados do usuário (Etapa 11). */
    contextoId: uuid("contexto_id").references(() => contextos.id, {
      onDelete: "cascade",
    }),
    usuarioId: text("usuario_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    titulo: text("titulo").notNull().default("Nova conversa"),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("conversas_contexto_usuario_idx").on(
      t.contextoId,
      t.usuarioId,
      t.atualizadoEm,
    ),
  ],
);

export const mensagens = pgTable(
  "mensagens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversaId: uuid("conversa_id")
      .notNull()
      .references(() => conversas.id, { onDelete: "cascade" }),
    /** Nulo nas mensagens da conversa Geral (os contextos envolvidos ficam em metadados). */
    contextoId: uuid("contexto_id").references(() => contextos.id, {
      onDelete: "cascade",
    }),
    papel: papelMensagem("papel").notNull(),
    conteudo: text("conteudo").notNull(),
    origem: origemMensagem("origem").notNull().default("texto"),
    estado: estadoMensagem("estado").notNull().default("concluida"),
    /** Metadados técnicos (motor, modelo, tempos). Nunca credenciais. */
    metadados: jsonb("metadados")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("mensagens_conversa_idx").on(t.conversaId, t.criadoEm)],
);

export const conversasRelacoes = relations(conversas, ({ many, one }) => ({
  mensagens: many(mensagens),
  contexto: one(contextos, {
    fields: [conversas.contextoId],
    references: [contextos.id],
  }),
}));

export const mensagensRelacoes = relations(mensagens, ({ one }) => ({
  conversa: one(conversas, {
    fields: [mensagens.conversaId],
    references: [conversas.id],
  }),
}));
