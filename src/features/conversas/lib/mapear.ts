import type { mensagens } from "@/db/schema";

import type { MensagemConversa } from "../types/conversa";

export function mapearMensagem(
  m: typeof mensagens.$inferSelect,
): MensagemConversa {
  const duracao = m.metadados?.duracaoMs;
  const modelo = m.metadados?.modelo;
  const provedor = m.metadados?.provedor;
  const bloqueio = m.metadados?.bloqueioProvedor;
  const solicitado =
    m.metadados?.modeloSolicitado ?? m.metadados?.provedorSolicitado;
  const c = m.metadados?.conhecimento as
    | {
        usado?: Array<{ nome: string; contexto: string }>;
        registrados?: number;
        conflitos?: number;
        contextosEnvolvidos?: string[];
      }
    | undefined;
  const t = m.metadados?.tarefa as
    | { id?: string; agente?: string; estado?: string; continua?: boolean }
    | undefined;
  return {
    id: m.id,
    papel: m.papel,
    conteudo: m.conteudo,
    origem: m.origem,
    estado: m.estado,
    criadoEm: m.criadoEm.toISOString(),
    duracaoMs: typeof duracao === "number" ? duracao : undefined,
    ...(m.papel === "assistente" &&
      typeof modelo === "string" &&
      modelo && { modelo }),
    ...(m.papel === "assistente" &&
      typeof provedor === "string" &&
      provedor && { provedor }),
    ...(m.papel === "assistente" &&
      typeof bloqueio === "string" &&
      bloqueio && {
        substituicao: {
          solicitado: typeof solicitado === "string" ? solicitado : "",
          motivo: bloqueio,
        },
      }),
    // Etapa 12.1: mensagem ligada a uma tarefa de agente (criada ou concluída).
    ...(t?.id && {
      tarefa: {
        id: t.id,
        agente: t.agente ?? "",
        estado: t.estado ?? "",
        continua: !!t.continua,
      },
    }),
    ...(c && {
      conhecimento: {
        usado: (c.usado ?? []).map(({ nome, contexto }) => ({
          nome,
          contexto,
        })),
        registrados: c.registrados ?? 0,
        conflitos: c.conflitos ?? 0,
        contextosEnvolvidos: c.contextosEnvolvidos ?? [],
      },
    }),
  };
}
