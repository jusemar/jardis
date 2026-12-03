"use server";

import { desc, eq } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import { conversas, mensagens } from "@/db/schema";
import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import { capacidadesDoAgente } from "@/features/autenticacao/lib/permissoes";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";
import {
  AcessoNegadoErro,
  exigirContexto,
} from "@/features/contextos/lib/exigir-contexto";
import {
  interromperExecucao,
  LimiteExcedidoErro,
  LIMITES,
  reservarExecucao,
} from "@/features/motores/lib/limites";
import { montarPromptSistema } from "@/features/motores/lib/prompt-sistema";
import { obterMotorPadrao } from "@/features/motores/lib/registro-motores";
import { ErroMotor, type MensagemMotor } from "@/features/motores/types/motor";

import { mapearMensagem } from "../lib/mapear";
import { esquemaEnviarMensagem } from "../schemas/mensagem";
import type { ResultadoEnvio } from "../types/conversa";

const TEXTO_ERRO: Record<ErroMotor["codigo"], string> = {
  indisponivel:
    "O motor de inteligência está indisponível no momento. Tente novamente em instantes.",
  tempo_esgotado:
    "O motor demorou demais para responder. Tente uma pergunta mais curta.",
  interrompido: "Resposta interrompida.",
  resposta_invalida: "O motor não devolveu uma resposta válida.",
};

/**
 * Envia uma mensagem ao Jardis: valida acesso e limites, grava a pergunta, chama o motor
 * só com o histórico DESTA conversa e grava a resposta (ou o erro). Tudo auditado.
 */
export async function enviarMensagem(
  entrada: unknown,
): Promise<ResultadoEnvio> {
  const validacao = esquemaEnviarMensagem.safeParse(entrada);
  if (!validacao.success)
    return {
      ok: false,
      erro: validacao.error.issues[0]?.message ?? "Dados inválidos.",
    };
  const dados = validacao.data;

  let acesso;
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

  let reserva;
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
  const motor = obterMotorPadrao();
  let conversaId: string | undefined;
  try {
    // 1) Conversa (existente e visível, ou nova) + pergunta + histórico, numa transação com RLS.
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
      return { id, recentes: recentes.reverse() };
    });
    if (!preparo)
      return { ok: false, erro: "Conversa não encontrada neste contexto." };
    conversaId = preparo.id;

    // 2) Histórico autorizado: só desta conversa, só mensagens concluídas, limitado em tamanho.
    const historico: MensagemMotor[] = [];
    let total = 0;
    for (const m of [...preparo.recentes].reverse()) {
      if (m.estado !== "concluida") continue;
      total += m.conteudo.length;
      if (total > LIMITES.caracteresDeHistorico) break;
      historico.unshift({ papel: m.papel, conteudo: m.conteudo });
    }
    const pedido: MensagemMotor[] = [
      {
        papel: "sistema",
        conteudo: montarPromptSistema(acesso.contexto, dados.origem === "voz"),
      },
      ...historico,
    ];

    // 3) Motor (com interrupção e tempo-limite).
    let conteudo: string;
    let estado: "concluida" | "erro" | "interrompida" = "concluida";
    let metadados: Record<string, unknown> = { motor: motor.id };
    try {
      const r = await motor.conversar({
        mensagens: pedido,
        sinal: reserva.sinal,
      });
      conteudo = r.texto;
      metadados = { ...metadados, modelo: r.modelo, duracaoMs: r.duracaoMs };
    } catch (erro) {
      const codigo = erro instanceof ErroMotor ? erro.codigo : "indisponivel";
      estado = codigo === "interrompido" ? "interrompida" : "erro";
      conteudo = TEXTO_ERRO[codigo];
      metadados = { ...metadados, erro: codigo };
    }

    // 4) Resposta gravada (inclusive erro/interrupção, para o histórico ser fiel).
    const resposta = await comEscopo(escopo, async (tx) => {
      const [linha] = await tx
        .insert(mensagens)
        .values({
          conversaId: preparo.id,
          contextoId: acesso.contexto.id,
          papel: "assistente",
          conteudo,
          estado,
          metadados,
        })
        .returning();
      await tx
        .update(conversas)
        .set({ atualizadoEm: new Date() })
        .where(eq(conversas.id, preparo.id));
      return linha;
    });

    await registrarAuditoria({
      usuarioId: acesso.usuarioId,
      contextoId: acesso.contexto.id,
      acao: "conversa.mensagem",
      recurso: preparo.id,
      resultado: estado === "erro" ? "erro" : "permitido",
      detalhes: {
        ...metadados,
        origem: dados.origem,
        caracteres: dados.texto.length,
        estado,
        historico: historico.length,
      },
    });
    return {
      ok: true,
      conversaId: preparo.id,
      resposta: mapearMensagem(resposta),
    };
  } catch (erro) {
    console.error(
      "[conversas] falha ao enviar",
      erro instanceof Error ? erro.message : erro,
    );
    return { ok: false, erro: "Falha ao processar a mensagem.", conversaId };
  } finally {
    reserva.liberar();
  }
}

/** Interrompe a resposta em andamento do usuário atual. */
export async function interromperResposta(): Promise<boolean> {
  const acesso = await obterAcesso();
  if (!acesso.permitido) return false;
  return interromperExecucao(acesso.usuario.id);
}
