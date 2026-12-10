// Configurações da plataforma, cofre de credenciais de provedores, telemetria de consumo e cache de
// pesquisas (migration 0008). RLS: configurações legíveis por usuários autenticados e alteradas só pelo
// proprietário; credenciais só cifradas e só para o proprietário (o servidor lê o cifrado por função);
// consumo por usuário (o proprietário vê tudo); cache por contexto visível.
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { tarefas } from "./agentes";
import { user } from "./autenticacao";
import { contextos } from "./contextos";
import { conversas } from "./conversas";

export const configuracoesPlataforma = pgTable("configuracoes_plataforma", {
  chave: text("chave").primaryKey(),
  valor: jsonb("valor").notNull(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
    .notNull()
    .defaultNow(),
  atualizadoPor: text("atualizado_por").references(() => user.id, {
    onDelete: "set null",
  }),
});

export const credenciaisProvedores = pgTable("credenciais_provedores", {
  provedor: text("provedor").primaryKey(),
  /** AES-256-GCM (chave só no ambiente do servidor). Nunca sai do servidor. */
  cifrado: text("cifrado").notNull(),
  /** Ex.: "••••••3f9a" — único dado exibido. */
  mascara: text("mascara").notNull(),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
    .notNull()
    .defaultNow(),
  atualizadoPor: text("atualizado_por").references(() => user.id, {
    onDelete: "set null",
  }),
});

export type EstadoConsumo =
  "reservada" | "sucesso" | "falha" | "bloqueada" | "cache" | "liberada";

export const consumoServicos = pgTable(
  "consumo_servicos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ocorridoEm: timestamp("ocorrido_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    tipo: text("tipo").$type<"ia" | "pesquisa">().notNull(),
    provedor: text("provedor").notNull(),
    modelo: text("modelo"),
    mecanismo: text("mecanismo"),
    usuarioId: text("usuario_id").references(() => user.id, {
      onDelete: "set null",
    }),
    contextoId: uuid("contexto_id").references(() => contextos.id, {
      onDelete: "set null",
    }),
    agente: text("agente"),
    conversaId: uuid("conversa_id").references(() => conversas.id, {
      onDelete: "set null",
    }),
    tarefaId: uuid("tarefa_id").references(() => tarefas.id, {
      onDelete: "set null",
    }),
    solicitacaoId: text("solicitacao_id"),
    estado: text("estado").$type<EstadoConsumo>().notNull(),
    latenciaMs: integer("latencia_ms"),
    /** NULL = o provedor não informou (≠ zero). */
    tokensEntrada: integer("tokens_entrada"),
    tokensSaida: integer("tokens_saida"),
    tokensCache: integer("tokens_cache"),
    pesquisas: integer("pesquisas"),
    /** Contou na franquia/cobrança? NULL = desconhecido. */
    cobrada: boolean("cobrada"),
    custoEstimado: numeric("custo_estimado", { precision: 14, scale: 6 }),
    custoReservado: numeric("custo_reservado", { precision: 14, scale: 6 }),
    moeda: text("moeda"),
    precoRef: jsonb("preco_ref"),
    detalhe: jsonb("detalhe").notNull().default({}),
  },
  (t) => [
    index("consumo_servicos_periodo_idx").on(t.tipo, t.provedor, t.ocorridoEm),
  ],
);

export const cachePesquisas = pgTable(
  "cache_pesquisas",
  {
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    chave: text("chave").notNull(),
    consulta: text("consulta").notNull(),
    provedor: text("provedor").notNull(),
    mecanismo: text("mecanismo"),
    resultados: jsonb("resultados").notNull(),
    criadoEm: timestamp("criado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.contextoId, t.chave] })],
);
