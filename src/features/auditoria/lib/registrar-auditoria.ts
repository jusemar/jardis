import "server-only";

import { comEscopo } from "@/db/connection";
import { registrosAuditoria } from "@/db/schema";

export type EventoAuditoria = {
  usuarioId: string | null;
  contextoId: string | null;
  acao: string;
  recurso?: string;
  resultado: "permitido" | "negado" | "erro";
  /** Só metadados técnicos. NUNCA conteúdo de mensagens, senhas ou tokens. */
  detalhes?: Record<string, unknown>;
};

/** Registra um evento de auditoria. Falha de auditoria não derruba a operação, mas é logada. */
export async function registrarAuditoria(evento: EventoAuditoria) {
  try {
    await comEscopo(
      { usuarioId: evento.usuarioId, contextoId: evento.contextoId },
      (tx) =>
        tx.insert(registrosAuditoria).values({
          usuarioId: evento.usuarioId,
          contextoId: evento.contextoId,
          acao: evento.acao,
          recurso: evento.recurso ?? null,
          resultado: evento.resultado,
          detalhes: evento.detalhes ?? {},
        }),
    );
  } catch (erro) {
    console.error(
      "[auditoria] falha ao registrar",
      evento.acao,
      erro instanceof Error ? erro.message : erro,
    );
  }
}
