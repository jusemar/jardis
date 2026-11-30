// Registro de auditoria: só inserção pelo papel da aplicação (sem UPDATE/DELETE).
// Guarda ação, recurso e resultado; NUNCA o conteúdo das mensagens ou credenciais.
import {
  bigserial,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const resultadoAuditoria = pgEnum("resultado_auditoria", [
  "permitido",
  "negado",
  "erro",
]);

export const registrosAuditoria = pgTable(
  "registros_auditoria",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    ocorridoEm: timestamp("ocorrido_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
    usuarioId: text("usuario_id"),
    contextoId: uuid("contexto_id"),
    acao: text("acao").notNull(),
    recurso: text("recurso"),
    resultado: resultadoAuditoria("resultado").notNull(),
    detalhes: jsonb("detalhes")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
  },
  (t) => [index("registros_auditoria_ocorrido_idx").on(t.ocorridoEm)],
);
