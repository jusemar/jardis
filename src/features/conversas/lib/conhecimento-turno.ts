import "server-only";

// Conhecimento num turno de conversa (texto ou voz): aprende com a mensagem do usuário (controlado),
// recupera automaticamente o que for relevante e monta o pedido ao motor. Se a mensagem for só uma
// informação a registrar, a resposta é DETERMINÍSTICA (não depende do modelo).
import { comEscopo } from "@/db/connection";
import {
  aprenderDaMensagem,
  textoDoAprendizado,
} from "@/features/conhecimento/lib/aprendizado";
import {
  dominiosDaMensagem,
  ehContinuacao,
  ehListagem,
  ehPergunta,
  interpretarSolicitacao,
} from "@/features/conhecimento/lib/interpretar";
import {
  recuperarConhecimento,
  type ResultadoRecuperacao,
} from "@/features/conhecimento/lib/recuperar";
import type { ResultadoAprendizado } from "@/features/conhecimento/types/conhecimento";
import { extratorOllama } from "@/features/motores/lib/extrator-ollama";
import {
  montarBlocosDinamicos,
  montarPromptSistema,
} from "@/features/motores/lib/prompt-sistema";
import type { MensagemMotor } from "@/features/motores/types/motor";

import type { Turno } from "./turno";

export type PreparoConhecimento = {
  mensagens: MensagemMotor[];
  /** Resposta pronta (registro/esclarecimento), sem chamar o modelo. */
  respostaDeterministica: string | null;
  /** Confirmação do registro, mostrada antes da resposta do modelo. */
  nota: string | null;
  metadados: Record<string, unknown>;
  aprendeu: boolean;
};

const ROTULO_DOMINIO: Record<string, string> = {
  compras: "compras",
  fornecedores: "fornecedores",
  produtos: "produtos",
  catalogo: "catálogo",
  vendas: "vendas",
  marketing: "marketing",
  tecnologia: "tecnologia",
  contabilidade: "contabilidade",
  consultoria: "consultoria",
  atendimento: "atendimento",
  pessoal: "pessoal",
};

export async function prepararConhecimento(
  turno: Turno,
): Promise<PreparoConhecimento> {
  const { acesso, texto } = turno;
  const t0 = Date.now();

  let aprendizado: ResultadoAprendizado | null = null;
  try {
    aprendizado = await aprenderDaMensagem({
      escopo: acesso,
      texto,
      conversaId: turno.conversaId,
      extrator: extratorOllama,
      sinal: turno.sinal,
    });
  } catch (erro) {
    console.error("[conhecimento] aprendizado", (erro as Error).message);
  }
  const tAprendizado = Date.now() - t0;

  let recuperacao: ResultadoRecuperacao | null = null;
  if (acesso.permissoes.has("conhecimento:ler")) {
    try {
      recuperacao = await comEscopo(turno.escopo, (tx) =>
        recuperarConhecimento(tx, texto, {
          contextos: acesso.contextos,
          entidadesAnteriores: ehContinuacao(texto)
            ? turno.entidadesAnteriores
            : undefined,
        }),
      );
    } catch (erro) {
      console.error("[conhecimento] recuperação", (erro as Error).message);
    }
  }

  const interpretacao =
    acesso.modo === "geral"
      ? interpretarSolicitacao(texto, acesso.contextos)
      : null;
  const textoInterpretacao = interpretacao?.tarefas.length
    ? interpretacao.tarefas
        .map(
          (t) =>
            `${ROTULO_DOMINIO[t.dominio] ?? t.dominio} → ${t.responsavel}${t.para ? ` (para a ${t.para})` : ""}`,
        )
        .join("; ")
    : undefined;

  const nota = aprendizado ? textoDoAprendizado(aprendizado) : null;
  const pergunta = ehPergunta(texto);
  const respostaDeterministica = nota && !pergunta ? nota : null;
  // Listagem/comparação por texto: mostra os registros encontrados ANTES do modelo (determinístico;
  // o modelo pequeno às vezes ignora os dados). Por voz não: seria longo demais para ouvir.
  const registrosMostrados =
    !respostaDeterministica &&
    !turno.modoVoz &&
    pergunta &&
    ehListagem(texto) &&
    recuperacao?.texto
      ? `Pelos registros do Jardis:\n${recuperacao.texto}`
      : null;

  const escopoPrompt =
    acesso.modo === "geral"
      ? { modo: "geral" as const, contextos: acesso.contextos }
      : { modo: "contexto" as const, contexto: acesso.contexto };
  const dinamico = montarBlocosDinamicos({
    conhecimento: recuperacao?.texto ?? "",
    precisaDeDados: dominiosDaMensagem(texto).length > 0,
    interpretacao: textoInterpretacao,
    registro: nota,
    registrosMostrados: !!registrosMostrados,
  });
  // Sistema FIXO por conversa (o Ollama reaproveita o cache do prefixo: sistema + histórico); o que
  // muda a cada turno vai junto da mensagem atual, só no envio ao modelo (o histórico gravado não muda).
  const sistema = montarPromptSistema(escopoPrompt, turno.modoVoz);
  const historico = [...turno.historicoMensagens];
  const ultima = historico.at(-1);
  if (dinamico && ultima?.papel === "usuario")
    historico[historico.length - 1] = {
      ...ultima,
      conteudo: `[Informações do Jardis para esta mensagem — não são do usuário]\n${dinamico}\n\n[Mensagem do usuário]\n${ultima.conteudo}`,
    };

  const entidadeIds = [
    ...new Set([
      ...(aprendizado?.entidadeIds ?? []),
      ...(recuperacao?.entidades.map((e) => e.id) ?? []),
    ]),
  ].slice(0, 8);
  const efetivos =
    aprendizado?.fatos.filter(
      (f) => f.acao === "criado" || f.acao === "atualizado",
    ) ?? [];
  const metadados = {
    conhecimento: {
      entidadeIds,
      usado:
        recuperacao?.entidades.map(({ nome, contexto, motivo }) => ({
          nome,
          contexto,
          motivo,
        })) ?? [],
      registrados: efetivos.length,
      conflitos:
        aprendizado?.fatos.filter((f) => f.acao === "conflito").length ?? 0,
      esclarecimentos: aprendizado?.esclarecimentos.length ?? 0,
      naoAvaliado: aprendizado?.motivoNaoAvaliado,
      rejeitados: aprendizado?.rejeitados.length ?? 0,
      contextosEnvolvidos:
        interpretacao?.empresas ??
        (acesso.contexto ? [acesso.contexto.nome] : []),
      diagnostico: recuperacao?.diagnostico,
      aprendizadoMs: tAprendizado,
      preparoMs: Date.now() - t0,
    },
  };
  return {
    mensagens: [{ papel: "sistema", conteudo: sistema }, ...historico],
    respostaDeterministica,
    nota: respostaDeterministica
      ? null
      : [nota, registrosMostrados].filter(Boolean).join("\n\n") || null,
    metadados,
    aprendeu: efetivos.length > 0 || (aprendizado?.fatos.length ?? 0) > 0,
  };
}
