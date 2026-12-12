import "server-only";

import { desc, eq } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import { conversas, mensagens } from "@/db/schema";
import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import { capacidadesDoAgente } from "@/features/autenticacao/lib/permissoes";
import { AcessoNegadoErro } from "@/features/contextos/lib/exigir-contexto";
import {
  escopoBanco,
  type EscopoConversa,
  exigirEscopoConversa,
} from "@/features/contextos/lib/exigir-escopo-conversa";
import {
  LimiteExcedidoErro,
  LIMITES,
  reservarExecucao,
} from "@/features/motores/lib/limites";
import { opcoesGeracao } from "@/features/motores/lib/prompt-sistema";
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
  nao_autorizado:
    "Esse modelo externo ainda não foi autorizado pelo proprietário. Nada foi enviado.",
  limite_atingido:
    "O limite de consumo autorizado para modelos pagos foi atingido. Nada foi enviado.",
  sem_credencial:
    "O modelo externo não está configurado no servidor. Nada foi enviado.",
};

export type Turno = {
  acesso: EscopoConversa;
  /** Escopo do banco (RLS): contexto específico ou Geral. */
  escopo: ReturnType<typeof escopoBanco>;
  conversaId: string;
  /** Pergunta do usuário (base do aprendizado e da recuperação do conhecimento). */
  texto: string;
  modoVoz: boolean;
  /** Histórico autorizado desta conversa (sem as instruções de sistema, montadas depois). */
  historicoMensagens: MensagemMotor[];
  /** Entidades usadas na resposta anterior (continuidade: "e o prazo dela?"). */
  entidadesAnteriores: string[];
  /** Consulta da pesquisa na internet da resposta anterior (continuação: "e em Betim?"). */
  pesquisaAnterior?: string;
  anteriores?: {
    registradas: string[];
    fatos: string[];
    consultadas: string[];
  };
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

  let acesso: EscopoConversa;
  try {
    acesso = await exigirEscopoConversa(dados.contexto, "conversas:usar");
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

  const escopo = escopoBanco(acesso);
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
            contextoId: escopo.contextoId,
            usuarioId: acesso.usuarioId,
            titulo: dados.texto.slice(0, 60),
          })
          .returning({ id: conversas.id });
        id = nova.id;
      }
      await tx.insert(mensagens).values({
        conversaId: id,
        contextoId: escopo.contextoId,
        papel: "usuario",
        conteudo: dados.texto,
        origem: dados.origem,
      });
      const recentes = await tx
        .select({
          papel: mensagens.papel,
          conteudo: mensagens.conteudo,
          estado: mensagens.estado,
          metadados: mensagens.metadados,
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

    // Continuidade do conhecimento: entidades usadas na última resposta.
    const ultimaResposta = preparo.recentes.find(
      (m) => m.papel === "assistente",
    );
    const anteriores = (
      ultimaResposta?.metadados as
        { conhecimento?: { entidadeIds?: unknown } } | undefined
    )?.conhecimento?.entidadeIds;
    const entidadesAnteriores = Array.isArray(anteriores)
      ? anteriores.filter((x): x is string => typeof x === "string").slice(0, 5)
      : [];
    const consultaAnterior = (
      ultimaResposta?.metadados as
        { pesquisa?: { consulta?: unknown } } | undefined
    )?.pesquisa?.consulta;
    // O que a última resposta REGISTROU (alvo de "essa informação", "esse valor está errado").
    const registro = (
      ultimaResposta?.metadados as
        | {
            conhecimento?: {
              registro?: { entidadeIds?: unknown; fatoIds?: unknown };
            };
          }
        | undefined
    )?.conhecimento?.registro;
    const soTextos = (v: unknown) =>
      Array.isArray(v)
        ? v.filter((x): x is string => typeof x === "string").slice(0, 20)
        : [];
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
        texto: dados.texto,
        modoVoz,
        historicoMensagens: historico,
        entidadesAnteriores,
        ...(typeof consultaAnterior === "string" && {
          pesquisaAnterior: consultaAnterior,
        }),
        anteriores: {
          registradas: soTextos(registro?.entidadeIds),
          fatos: soTextos(registro?.fatoIds),
          consultadas: entidadesAnteriores,
        },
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
    /** HTTP e erro original do provedor (mascarado), para diagnóstico; nunca vai ao texto da resposta. */
    detalhe: erro instanceof ErroMotor ? erro.detalhe : undefined,
  };
}
