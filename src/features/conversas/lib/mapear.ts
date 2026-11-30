import type { mensagens } from "@/db/schema";

import type { MensagemConversa } from "../types/conversa";

export function mapearMensagem(
  m: typeof mensagens.$inferSelect,
): MensagemConversa {
  const duracao = m.metadados?.duracaoMs;
  return {
    id: m.id,
    papel: m.papel,
    conteudo: m.conteudo,
    origem: m.origem,
    estado: m.estado,
    criadoEm: m.criadoEm.toISOString(),
    duracaoMs: typeof duracao === "number" ? duracao : undefined,
  };
}
