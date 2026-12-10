// Agentes, tarefas, execuções e aprovações (Etapa 12.1). Tudo no PostgreSQL existente (fila sem Redis).
// O RLS (migration 0007) isola por contexto e por solicitante; o processo do servidor reivindica tarefas
// por função SECURITY DEFINER e depois trabalha com o escopo do solicitante (nunca mais que ele).
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { user } from "./autenticacao";
import { contextos } from "./contextos";
import { conversas } from "./conversas";

export const estadoAgente = pgEnum("estado_agente", ["ativo", "pausado"]);

/** Configuração operacional dos agentes (a definição — instruções, ferramentas, limites — vive no código). */
export const agentes = pgTable("agentes", {
  slug: text("slug").primaryKey(),
  nome: text("nome").notNull(),
  especialidade: text("especialidade").notNull(),
  estado: estadoAgente("estado").notNull().default("ativo"),
  /** Provedor e modelo configuráveis (nulo = agente determinístico, sem modelo de linguagem). */
  provedor: text("provedor"),
  modelo: text("modelo"),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const estadoTarefa = pgEnum("estado_tarefa", [
  "pendente",
  "planejamento",
  "execucao",
  "aguardando_autorizacao",
  "concluida",
  "falhou",
  "cancelada",
]);

export const tarefas = pgTable(
  "tarefas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    solicitanteId: text("solicitante_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    agente: text("agente")
      .notNull()
      .references(() => agentes.slug),
    /** Tarefa que originou esta (colaboração: pesquisa → análise). */
    tarefaPaiId: uuid("tarefa_pai_id"),
    conversaId: uuid("conversa_id").references(() => conversas.id, {
      onDelete: "set null",
    }),
    objetivo: text("objetivo").notNull(),
    /** Entrada validada (Zod) do agente. */
    parametros: jsonb("parametros").notNull().default({}),
    estado: estadoTarefa("estado").notNull().default("pendente"),
    /** Etapas reais (progresso = concluídas / previstas). */
    etapasPrevistas: integer("etapas_previstas").notNull().default(0),
    etapasConcluidas: integer("etapas_concluidas").notNull().default(0),
    etapaAtual: text("etapa_atual"),
    resultado: jsonb("resultado"),
    erro: text("erro"),
    /** Mesma atividade ativa não é criada duas vezes (índice único parcial). */
    chaveDuplicidade: text("chave_duplicidade").notNull(),
    tentativas: integer("tentativas").notNull().default(0),
    cancelamentoSolicitado: boolean("cancelamento_solicitado")
      .notNull()
      .default(false),
    /** Modelo efetivamente usado nas chamadas de linguagem (nulo = nenhuma). */
    modelo: text("modelo"),
    criadaEm: timestamp("criada_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    iniciadaEm: timestamp("iniciada_em", { withTimezone: true }),
    concluidaEm: timestamp("concluida_em", { withTimezone: true }),
    /** Sinal de vida do executor: tarefa "em execução" sem sinal recente foi interrompida. */
    sinalEm: timestamp("sinal_em", { withTimezone: true }),
  },
  (t) => [
    index("tarefas_contexto_idx").on(t.contextoId, t.criadaEm),
    index("tarefas_estado_idx").on(t.estado, t.criadaEm),
    uniqueIndex("tarefas_ativa_unica_idx")
      .on(t.contextoId, t.chaveDuplicidade)
      .where(
        sql`estado in ('pendente','planejamento','execucao','aguardando_autorizacao')`,
      ),
  ],
);

/** Histórico de cada tarefa: estados, etapas, ferramentas, fontes, erros (só acrescenta). */
export const tarefaEventos = pgTable(
  "tarefa_eventos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tarefaId: uuid("tarefa_id")
      .notNull()
      .references(() => tarefas.id, { onDelete: "cascade" }),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    ocorridoEm: timestamp("ocorrido_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    tipo: text("tipo").notNull(),
    descricao: text("descricao").notNull(),
    dados: jsonb("dados").notNull().default({}),
  },
  (t) => [index("tarefa_eventos_tarefa_idx").on(t.tarefaId, t.ocorridoEm)],
);

export const estadoAprovacao = pgEnum("estado_aprovacao", [
  "pendente",
  "aprovada",
  "negada",
  "usada",
  "expirada",
]);

/**
 * Aprovação humana de UMA ação externa específica (ação + parâmetros + destinatário + empresa), com
 * validade e uso único. Uma autorização genérica não libera ações futuras.
 */
export const aprovacoes = pgTable(
  "aprovacoes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contextoId: uuid("contexto_id")
      .notNull()
      .references(() => contextos.id, { onDelete: "cascade" }),
    tarefaId: uuid("tarefa_id").references(() => tarefas.id, {
      onDelete: "set null",
    }),
    agente: text("agente").notNull(),
    acao: text("acao").notNull(),
    parametros: jsonb("parametros").notNull().default({}),
    destinatario: text("destinatario"),
    /** Hash canônico de ação + parâmetros + destinatário + contexto: só libera exatamente isso. */
    assinatura: text("assinatura").notNull(),
    responsavelId: text("responsavel_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    estado: estadoAprovacao("estado").notNull().default("pendente"),
    validaAte: timestamp("valida_ate", { withTimezone: true }).notNull(),
    criadaEm: timestamp("criada_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    decididaEm: timestamp("decidida_em", { withTimezone: true }),
    decididaPor: text("decidida_por"),
    usadaEm: timestamp("usada_em", { withTimezone: true }),
  },
  (t) => [index("aprovacoes_contexto_idx").on(t.contextoId, t.estado)],
);

/**
 * Experiência profissional dos agentes (formação profissional, migração 0009): correções do
 * proprietário, procedimentos e estratégias aprovados, falhas, conhecimentos e exemplos. Proposta →
 * aprovada/rejeitada → arquivada; nunca apagada. Não altera instruções, permissões nem competências.
 */
export const experienciasAgentes = pgTable(
  "experiencias_agentes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agente: text("agente")
      .notNull()
      .references(() => agentes.slug),
    tipo: text("tipo").notNull(),
    conteudo: text("conteudo").notNull(),
    efeito: jsonb("efeito").notNull().default({}),
    estado: text("estado")
      .$type<"proposta" | "aprovada" | "rejeitada" | "arquivada">()
      .notNull()
      .default("proposta"),
    contextoId: uuid("contexto_id").references(() => contextos.id, {
      onDelete: "cascade",
    }),
    tarefaId: uuid("tarefa_id").references(() => tarefas.id, {
      onDelete: "set null",
    }),
    versaoFicha: text("versao_ficha").notNull(),
    autorId: text("autor_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    criadaEm: timestamp("criada_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    decididaPor: text("decidida_por").references(() => user.id, {
      onDelete: "set null",
    }),
    decididaEm: timestamp("decidida_em", { withTimezone: true }),
    motivoDecisao: text("motivo_decisao"),
  },
  (t) => [index("experiencias_agentes_agente_idx").on(t.agente, t.estado)],
);
