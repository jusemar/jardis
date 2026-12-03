import "server-only";

import { desc, eq } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import { conversas, mensagens } from "@/db/schema";
import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import { capacidadesDoAgente } from "@/features/autenticacao/lib/permissoes";
import {
  type AcessoContexto,
  AcessoNegadoErro,
  exigirContexto,
} from "@/features/contextos/lib/exigir-contexto";
import {
  LimiteExcedidoErro,
  LIMITES,
  reservarExecucao,
} from "@/features/motores/lib/limites";
import {
  montarPromptSistema,
  opcoesGeracao,
} from "@/features/motores/lib/prompt-sistema";
import {
  ErroMotor,
  type MensagemMotor,
  type OpcoesGeracao,
} from "@/features/motores/types/motor";

import { esquemaEnviarMensagem } from "../schemas/mensagem";
import type { MensagemConversa } from "../types/conversa";
import { mapearMensagem } from "./mapear";

// Regras de UM turno de conversa, compartilhadas pela ação de texto e pela rota de
// resposta progressiva (voz): acesso, capacidade do agente, limites, pergunta gravada,
// histórico autorizado (só desta conversa), resposta gravada e auditoria.

export const TEXTO_ERRO: Record<ErroMotor["codigo"], string> = {
  indisponivel:
    "O motor de inteligência está indisponível no momento. Tente novamente em instantes.",
  tempo_esgotado:
    "O motor demorou demais para responder. Tente uma pergunta mais curta.",
  interrompido: "Resposta interrompida.",
  resposta_invalida: "O motor não devolveu uma resposta válida.",
};

export type Turno = {
  acesso: AcessoContexto;
  escopo: { usuarioId: string; contextoId: string };
  conversaId: string;
  pedido: MensagemMotor[];
  opcoes: OpcoesGeracao;
  origem: "texto" | "voz";
  caracteres: number;
  historico: number;
  sinal: AbortSignal;
  liberar: () => void;
};

export type ResultadoInicio =
  { ok: true; turno: Turno } | { ok: false; erro: string; conversaId?: string };

/** Valida, reserva a execução e grava a pergunta. Quem recebe o turno DEVE chamar `liberar()`. */
export async function iniciarTurno(
  entrada: unknown,
  opcoes?: { modoVoz?: boolean },
): Promise<ResultadoInicio> {
  const validacao = esquemaEnviarMensagem.safeParse(entrada);
  if (!validacao.success)
    return {
      ok: false,
      erro: validacao.error.issues[0]?.message ?? "Dados inválidos.",
    };
  const dados = validacao.data;
  const modoVoz = opcoes?.modoVoz ?? dados.origem === "voz";

  let acesso: AcessoContexto;
  try {
    acesso = await exigirContexto(dados.contexto, "conversas:usar");
  } catch (erro) {
    if (erro instanceof AcessoNegadoErro)
      return { ok: false, erro: "Acesso negado a este contexto." };
    throw erro;
  }
  if (
    !capacidadesDoAgente(["conversar"], acesso.permissoes).includes("conversar")
  ) {
    return { ok: false, erro: "Sem permissão para conversar neste contexto." };
  }

  let reserva: ReturnType<typeof reservarExecucao>;
  try {
    reserva = reservarExecucao(acesso.usuarioId);
  } catch (erro) {
    if (erro instanceof LimiteExcedidoErro)
      return { ok: false, erro: erro.message };
    throw erro;
  }

  const escopo = {
    usuarioId: acesso.usuarioId,
    contextoId: acesso.contexto.id,
  };
  try {
    const preparo = await comEscopo(escopo, async (tx) => {
      let id = dados.conversaId;
      if (id) {
        const [existente] = await tx
          .select({ id: conversas.id })
          .from(conversas)
          .where(eq(conversas.id, id));
        if (!existente) return null;
      } else {
        const [nova] = await tx
          .insert(conversas)
          .values({
            contextoId: acesso.contexto.id,
            usuarioId: acesso.usuarioId,
            titulo: dados.texto.slice(0, 60),
          })
          .returning({ id: conversas.id });
        id = nova.id;
      }
      await tx.insert(mensagens).values({
        conversaId: id,
        contextoId: acesso.contexto.id,
        papel: "usuario",
        conteudo: dados.texto,
        origem: dados.origem,
      });
      const recentes = await tx
        .select({
          papel: mensagens.papel,
          conteudo: mensagens.conteudo,
          estado: mensagens.estado,
        })
        .from(mensagens)
        .where(eq(mensagens.conversaId, id))
        .orderBy(desc(mensagens.criadoEm))
        .limit(LIMITES.mensagensDeHistorico);
      return { id, recentes };
    });
    if (!preparo) {
      reserva.liberar();
      return { ok: false, erro: "Conversa não encontrada neste contexto." };
    }

    // Histórico autorizado: só desta conversa, só concluídas, das mais novas para trás até o limite.
    const historico: MensagemMotor[] = [];
    let total = 0;
    for (const m of preparo.recentes) {
      if (m.estado !== "concluida") continue;
      total += m.conteudo.length;
      if (total > LIMITES.caracteresDeHistorico) break;
      historico.unshift({ papel: m.papel, conteudo: m.conteudo });
    }
    return {
      ok: true,
      turno: {
        acesso,
        escopo,
        conversaId: preparo.id,
        pedido: [
          {
            papel: "sistema",
            conteudo: montarPromptSistema(acesso.contexto, modoVoz),
          },
          ...historico,
        ],
        opcoes: opcoesGeracao(modoVoz),
        origem: dados.origem,
        caracteres: dados.texto.length,
        historico: historico.length,
        sinal: reserva.sinal,
        liberar: reserva.liberar,
      },
    };
  } catch (erro) {
    reserva.liberar();
    throw erro;
  }
}

/** Grava a resposta (inclusive erro/interrupção, para o histórico ser fiel) e audita. */
export async function concluirTurno(
  turno: Turno,
  resultado: {
    conteudo: string;
    estado: "concluida" | "erro" | "interrompida";
    metadados: Record<string, unknown>;
  },
): Promise<MensagemConversa> {
  const linha = await comEscopo(turno.escopo, async (tx) => {
    const [nova] = await tx
      .insert(mensagens)
      .values({
        conversaId: turno.conversaId,
        contextoId: turno.escopo.contextoId,
        papel: "assistente",
        conteudo: resultado.conteudo,
        estado: resultado.estado,
        metadados: resultado.metadados,
      })
      .returning();
    await tx
      .update(conversas)
      .set({ atualizadoEm: new Date() })
      .where(eq(conversas.id, turno.conversaId));
    return nova;
  });
  await registrarAuditoria({
    usuarioId: turno.escopo.usuarioId,
    contextoId: turno.escopo.contextoId,
    acao: "conversa.mensagem",
    recurso: turno.conversaId,
    resultado: resultado.estado === "erro" ? "erro" : "permitido",
    detalhes: {
      ...resultado.metadados,
      origem: turno.origem,
      caracteres: turno.caracteres,
      estado: resultado.estado,
      historico: turno.historico,
    },
  });
  return mapearMensagem(linha);
}

/** Converte um erro do motor em resposta gravável. */
export function respostaDeErro(erro: unknown) {
  const codigo = erro instanceof ErroMotor ? erro.codigo : "indisponivel";
  return {
    codigo,
    estado: (codigo === "interrompido" ? "interrompida" : "erro") as
      "interrompida" | "erro",
    conteudo: TEXTO_ERRO[codigo],
  };
}
