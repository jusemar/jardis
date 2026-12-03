// Preferências individuais do usuário (só o próprio usuário lê e altera; RLS na migration 0003).
import { sql } from "drizzle-orm";
import { check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { user } from "./autenticacao";

export const preferenciasUsuario = pgTable(
  "preferencias_usuario",
  {
    usuarioId: text("usuario_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Como o Jardis decide que o usuário terminou de falar. */
    modoFimDaFala: text("modo_fim_da_fala").notNull().default("pausado"),
    /** Só no modo "personalizado": silêncio que encerra a fala (500 a 5000 ms). */
    silencioPersonalizadoMs: integer("silencio_personalizado_ms"),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "preferencias_modo_valido",
      sql`${t.modoFimDaFala} in ('rapido','normal','pausado','muito_pausado','personalizado','manual')`,
    ),
    check(
      "preferencias_silencio_valido",
      sql`${t.silencioPersonalizadoMs} is null or ${t.silencioPersonalizadoMs} between 500 and 5000`,
    ),
  ],
);
