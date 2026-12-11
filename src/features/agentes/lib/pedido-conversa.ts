import "server-only";

import { comEscopo } from "@/db/connection";
import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import { normalizar } from "@/features/conhecimento/lib/texto";
import type { EscopoConversa } from "@/features/contextos/lib/exigir-escopo-conversa";

import { MARCA_PEDIDO_SUGERIDO } from "../definicoes/pesquisa-fornecedores";
import { decidir } from "./orquestrador";
import { criarTarefa } from "./tarefas";

// Ponte entre a conversa (interface principal) e os agentes: um pedido de trabalho vira TAREFA real,
// registrada no PostgreSQL, e a resposta imediata é do CÓDIGO ("criei a tarefa…"), nunca do modelo —
// assim a conversa distingue uma resposta de uma tarefa em andamento. Pedido de trabalho não é
// conhecimento: nada é aprendido desta mensagem.

export type PedidoDeAgente = {
  resposta: string;
  metadados: Record<string, unknown>;
};

const AFIRMACAO =
  /^(?:sim|isso|isso mesmo|exato|exatamente|correto|certo|pode|pode sim|quis sim|foi isso|(?:sim|isso)[, ]+(?:pode|pode pesquisar|isso|exatamente|quis|correto|por favor)(?: pesquisar)?|pode pesquisar)(?: por favor)?$/;

/**
 * Resposta “sim” a um ESCLARECIMENTO do agente (ex.: “Você quis dizer Belo Horizonte e Contagem?”): devolve
 * o pedido sugerido gravado na resposta anterior do próprio código. Sem esclarecimento anterior → null.
 */
export function pedidoConfirmado(
  texto: string,
  respostaAnterior: string | null | undefined,
): string | null {
  if (!respostaAnterior) return null;
  const n = normalizar(texto)
    .replace(/[.!,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!AFIRMACAO.test(n)) return null;
  const m = new RegExp(`${MARCA_PEDIDO_SUGERIDO}“([^”]+)”`).exec(
    respostaAnterior,
  );
  return m?.[1] ?? null;
}

export async function tratarPedidoDeAgente(p: {
  acesso: EscopoConversa;
  texto: string;
  conversaId: string;
  conversaContextoId: string | null;
  /** Última resposta do Jardis nesta conversa (para confirmar um esclarecimento com “sim”). */
  respostaAnterior?: string | null;
}): Promise<PedidoDeAgente | null> {
  const confirmado = pedidoConfirmado(p.texto, p.respostaAnterior);
  const texto = confirmado ?? p.texto;
  const d = decidir(texto, p.acesso.papel, p.acesso.contextos);
  if (d.tipo === "nenhum") return null;
  if (d.tipo !== "tarefa")
    return {
      resposta: d.texto,
      metadados: {
        modo: "orquestrador",
        decisao: d.tipo,
        agente: d.agente.slug,
        ...(confirmado ? { pedidoConfirmado: confirmado } : {}),
      },
    };
  const escopo = {
    usuarioId: p.acesso.usuarioId,
    contextoId: d.contexto.id,
    modo: "contexto" as const,
  };
  const { tarefa, duplicada } = await comEscopo(escopo, (tx) =>
    criarTarefa(tx, {
      contextoId: d.contexto.id,
      solicitanteId: p.acesso.usuarioId,
      agente: d.agente.slug,
      objetivo: d.objetivo,
      entrada: d.entrada,
      etapasPrevistas: d.agente.etapas.length,
      origem: {
        conversaId: p.conversaId,
        conversaContextoId: p.conversaContextoId,
      },
    }),
  );
  await registrarAuditoria({
    usuarioId: p.acesso.usuarioId,
    contextoId: d.contexto.id,
    acao: duplicada ? "tarefa.duplicada" : "tarefa.criada",
    recurso: tarefa.id,
    resultado: "permitido",
    detalhes: { agente: d.agente.slug },
  });
  const link = `/admin/tarefas/${tarefa.id}`;
  const resposta = duplicada
    ? `Essa pesquisa já está em andamento (${tarefa.estado}) e não criei outra igual. Acompanhe em ${link}.`
    : `Criei a tarefa “${d.objetivo}” para o agente ${d.agente.nome}, na ${d.contexto.nome}.${d.entendimento ? ` ${d.entendimento}` : ""} Ela roda em segundo plano, só com pesquisa em páginas públicas: nenhum contato com fornecedores, cotação ou compra. Acompanhe o andamento em ${link}; quando terminar, aviso aqui com a lista de fornecedores e as fontes.`;
  return {
    resposta,
    metadados: {
      modo: "tarefa",
      tarefa: {
        id: tarefa.id,
        agente: d.agente.slug,
        estado: tarefa.estado,
        duplicada,
      },
      contextosEnvolvidos: [d.contexto.nome],
      // O texto original (fala transcrita ou digitada) continua gravado na mensagem do usuário.
      ...(confirmado ? { pedidoConfirmado: confirmado } : {}),
    },
  };
}
