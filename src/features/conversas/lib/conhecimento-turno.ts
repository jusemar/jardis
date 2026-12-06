import "server-only";

import { comEscopo } from "@/db/connection";
// Conhecimento num turno de conversa (texto ou voz): aprende com a mensagem do usuário (controlado),
// recupera automaticamente o que for relevante e monta o pedido ao motor. Se a mensagem for só uma
// informação a registrar, a resposta é DETERMINÍSTICA (não depende do modelo).
import { tratarPedidoDeAgente } from "@/features/agentes/lib/pedido-conversa";
import {
  aprenderDaMensagem,
  textoDoAprendizado,
} from "@/features/conhecimento/lib/aprendizado";
import {
  atributosCitados,
  entidadesDoHistorico,
  historicoDosAtributos,
  pedeHistoricoComercial,
  textoDoHistorico,
} from "@/features/conhecimento/lib/historico";
import {
  analisarIntencao,
  contextosMencionados,
  dependeDoHistorico,
  dominiosDaMensagem,
  ehContinuacao,
  ehListagem,
  INTENCOES_QUE_APRENDEM,
  interpretarSolicitacao,
  perguntaDeResponsabilidade,
  perguntaSobreFatoDaEmpresa,
  perguntaSobreFatoDoProprietario,
} from "@/features/conhecimento/lib/interpretar";
import { preferenciasRelevantes } from "@/features/conhecimento/lib/preferencias";
import {
  recuperarConhecimento,
  type ResultadoRecuperacao,
} from "@/features/conhecimento/lib/recuperar";
import type { ResultadoAprendizado } from "@/features/conhecimento/types/conhecimento";
import { extratorOllama } from "@/features/motores/lib/extrator-ollama";
import {
  descreverEcossistema,
  montarBlocosDinamicos,
  montarPromptSistema,
} from "@/features/motores/lib/prompt-sistema";
import type { MensagemMotor } from "@/features/motores/types/motor";

import {
  frasesDeResponsabilidade,
  selecionarHistorico,
} from "./higiene-resposta";
import type { Turno } from "./turno";

export type PreparoConhecimento = {
  mensagens: MensagemMotor[];
  /** Resposta pronta (registro/esclarecimento), sem chamar o modelo. */
  respostaDeterministica: string | null;
  /** Confirmação do registro, mostrada antes da resposta do modelo. */
  nota: string | null;
  metadados: Record<string, unknown>;
  aprendeu: boolean;
  /** Pedido de ação/planejamento: a saída do modelo é filtrada frase a frase (sem alegações). */
  filtrarPorFrase: boolean;
  /** Frase determinística acrescentada DEPOIS da resposta do modelo (ex.: quem é responsável). */
  complemento: string | null;
};

/** "isso ficará com a Nooo (compras) e a Netviu (marketing, para a Nooo)." */
function responsaveisEmFrase(
  interpretacao: ReturnType<typeof interpretarSolicitacao> | null,
) {
  // Agrupa por empresa: "a Nooo (compras, fornecedores e produtos)".
  const porEmpresa = new Map<string, string[]>();
  for (const t of interpretacao?.tarefas ?? []) {
    const chave = `${t.responsavel}|${t.para ?? ""}`;
    porEmpresa.set(chave, [
      ...(porEmpresa.get(chave) ?? []),
      ROTULO_DOMINIO[t.dominio] ?? t.dominio,
    ]);
  }
  const e = (itens: string[]) =>
    itens.length <= 1
      ? (itens[0] ?? "")
      : `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
  const partes = [...porEmpresa].map(([chave, dominios]) => {
    const [responsavel, para] = chave.split("|");
    return `a ${responsavel} (${e(dominios)}${para ? `, para a ${para}` : ""})`;
  });
  return `isso ficará com ${e(partes)}.`;
}

const ATRIBUTOS_COMERCIAIS = [
  "preco",
  "prazo_entrega",
  "pedido_minimo",
  "disponibilidade",
  "condicao_pagamento",
  "preco_venda",
  "valor",
  "vencimento",
  "periodicidade",
];

export const AVISO_EXECUCAO =
  "Ainda não executo ações como negociar, comprar, enviar mensagens ou publicar campanhas; isso virá com os agentes das próximas etapas. Nada foi feito.";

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

  // Etapa 12.1: pedido de trabalho para um agente vira TAREFA (resposta do código, sem aprendizado).
  const pedido = await tratarPedidoDeAgente({
    acesso,
    texto,
    conversaId: turno.conversaId,
    conversaContextoId: turno.escopo.contextoId,
  }).catch((erro) => {
    console.error("[agentes] orquestrador", (erro as Error).message);
    return {
      resposta:
        "Não consegui registrar a tarefa agora. Nenhuma pesquisa foi iniciada; tente de novo em instantes.",
      metadados: { modo: "orquestrador", decisao: "erro" },
    };
  });
  if (pedido)
    return {
      mensagens: [],
      respostaDeterministica: pedido.resposta,
      nota: null,
      metadados: { ...pedido.metadados, preparoMs: Date.now() - t0 },
      aprendeu: false,
      filtrarPorFrase: false,
      complemento: null,
    };

  let aprendizado: ResultadoAprendizado | null = null;
  try {
    aprendizado = await aprenderDaMensagem({
      escopo: acesso,
      texto,
      conversaId: turno.conversaId,
      extrator: extratorOllama,
      sinal: turno.sinal,
      anteriores: turno.anteriores,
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
  // Frases afirmativas (o modelo pequeno segue melhor do que "marketing → Netviu").
  const textoInterpretacao = interpretacao?.tarefas.length
    ? interpretacao.tarefas
        .map(
          (t) =>
            `A ${t.responsavel} é a empresa responsável por ${ROTULO_DOMINIO[t.dominio] ?? t.dominio}${t.para ? ` da ${t.para}` : ""}.`,
        )
        .join(" ")
    : undefined;

  const analise = analisarIntencao(texto);
  // Pedido de execução/autorização: o aviso de que nada foi feito é do CÓDIGO (não depende do modelo).
  const avisoExecucao =
    analise.principal === "execucao" || analise.principal === "autorizacao"
      ? AVISO_EXECUCAO
      : null;
  const querRegistrar = analise.frases.some((f) =>
    INTENCOES_QUE_APRENDEM.has(f.intencao),
  );
  // Frase de registro sem nada registrável: o CÓDIGO diz que nada foi gravado (o modelo alegava
  // "registrado com sucesso" quando o extrator não identificava os dados).
  const naoRegistrou =
    querRegistrar &&
    aprendizado &&
    !aprendizado.motivoNaoAvaliado &&
    !aprendizado.fatos.length &&
    !aprendizado.esclarecimentos.length &&
    !aprendizado.correcoes?.length
      ? "Não registrei nada desta mensagem: não identifiquei com segurança o que guardar (de quem é a informação e quais são os dados). Pode dizer de outro jeito, citando a empresa?"
      : null;
  const nota =
    [
      aprendizado ? textoDoAprendizado(aprendizado) : null,
      naoRegistrou,
      avisoExecucao,
    ]
      .filter(Boolean)
      .join(" ") || null;
  // Resposta inteira do CÓDIGO quando não há nada que dependa do modelo:
  // - só registro (confirmação determinística);
  // - só pedido de execução/autorização (aviso + quem cuidaria disso): o modelo pequeno alegava ações.
  const soPedidoDeAcao =
    !!avisoExecucao &&
    analise.frases.every((f) =>
      [
        "execucao",
        "autorizacao",
        "conversa",
        "registro",
        "atualizacao",
        "correcao",
      ].includes(f.intencao),
    );
  const respostaDeterministica =
    nota && (!analise.precisaResposta || soPedidoDeAcao)
      ? soPedidoDeAcao && textoInterpretacao
        ? `${nota} Quando estiver habilitado, ${responsaveisEmFrase(interpretacao)}`
        : nota
      : null;
  const pergunta = analise.principal === "consulta";
  // Histórico COMERCIAL pedido ("quais foram os preços anteriores?"): todas as versões vêm do
  // PostgreSQL, pelo código (o modelo pequeno omitia valores e tratava preços antigos como vigentes).
  const historicoComercial =
    !respostaDeterministica &&
    pergunta &&
    recuperacao?.entidades.length &&
    analise.frases.some(
      (f) => f.intencao === "consulta" && pedeHistoricoComercial(f.frase),
    )
      ? await comEscopo(turno.escopo, (tx) =>
          historicoDosAtributos(
            tx,
            entidadesDoHistorico(recuperacao!.entidades),
            {
              contextos: acesso.contextos,
              atributos: atributosCitados(texto).length
                ? atributosCitados(texto)
                : ATRIBUTOS_COMERCIAIS,
            },
          ),
        )
          .then((series) => textoDoHistorico(series, turno.modoVoz))
          .catch((erro) => {
            console.error("[conhecimento] histórico", (erro as Error).message);
            return null;
          })
      : null;
  // Só histórico/valor atual (sem outro assunto): a resposta inteira é do código.
  const historicoBasta =
    !!historicoComercial &&
    !interpretacao?.tarefas.some(
      (t) => !["fornecedores", "compras", "produtos"].includes(t.dominio),
    );
  // Listagem/comparação por texto: mostra os registros encontrados ANTES do modelo (determinístico;
  // o modelo pequeno às vezes ignora os dados). Por voz não: seria longo demais para ouvir.
  const registrosMostrados =
    !respostaDeterministica &&
    !historicoComercial &&
    !turno.modoVoz &&
    pergunta &&
    ehListagem(texto) &&
    recuperacao?.texto
      ? `Pelos registros do Jardis:\n${recuperacao.texto}`
      : null;

  // Pergunta sobre QUEM é responsável por uma área ("qual empresa criaria a campanha?"): a resposta é
  // um fato do ecossistema, dita pelo CÓDIGO ao final; o modelo responde só ao restante.
  const complemento =
    !respostaDeterministica && pergunta && interpretacao
      ? frasesDeResponsabilidade(texto, interpretacao)
      : null;

  // Preferências duradouras do proprietário (aprendidas por memória): só as RELEVANTES a esta mensagem.
  let preferencias: string[] = [];
  if (acesso.permissoes.has("conhecimento:ler")) {
    try {
      preferencias = await comEscopo(turno.escopo, (tx) =>
        preferenciasRelevantes(tx, texto, acesso.contextos),
      );
    } catch (erro) {
      console.error("[conhecimento] preferências", (erro as Error).message);
    }
  }

  const escopoPrompt =
    acesso.modo === "geral"
      ? { modo: "geral" as const, contextos: acesso.contextos }
      : { modo: "contexto" as const, contexto: acesso.contexto };
  const dominios = dominiosDaMensagem(texto);
  const precisaDeDados = dominios.length > 0;
  // Mensagem EMPRESARIAL: só então entram as regras de negócio (conversa geral fica livre delas).
  const empresarial =
    (acesso.modo !== "geral" && acesso.contexto.tipo === "empresa") ||
    dominios.some((d) => d !== "pessoal") ||
    !!recuperacao?.texto ||
    !!textoInterpretacao ||
    contextosMencionados(
      texto,
      acesso.contextos.filter((c) => c.tipo === "empresa"),
    ).length > 0 ||
    ["execucao", "autorizacao", "hipotetica"].includes(analise.principal);
  const dinamico = montarBlocosDinamicos({
    conhecimento: recuperacao?.texto ?? "",
    precisaDeDados,
    empresarial,
    ecossistema:
      acesso.modo === "geral"
        ? descreverEcossistema(acesso.contextos)
        : undefined,
    intencao: analise.principal,
    // Se o código vai dizer quem é responsável, o modelo não recebe o assunto (não o repete nem o erra).
    interpretacao: complemento ? undefined : textoInterpretacao,
    registro: nota,
    registrosMostrados: !!registrosMostrados || !!historicoComercial,
    responsabilidadeDita: !!complemento,
    preferencias,
  });
  // Sistema FIXO por conversa (o Ollama reaproveita o cache do prefixo: sistema + histórico); o que
  // muda a cada turno vai junto da mensagem atual, só no envio ao modelo (o histórico gravado não muda).
  const sistema = montarPromptSistema(escopoPrompt, turno.modoVoz);
  const depende = dependeDoHistorico(texto);
  const historico = selecionarHistorico(turno.historicoMensagens, depende);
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
  // Pergunta sobre um FATO (do proprietário ou de uma empresa citada) sem NENHUM registro encontrado:
  // a resposta é do código. O 2B inventava ("quarta é dia de descanso", "a reunião ainda não foi
  // marcada"). Ausência de registro ≠ inexistência; conselhos e conversa geral seguem com o modelo.
  const empresas = acesso.contextos.filter((c) => c.tipo === "empresa");
  const frasesSemRegistro =
    !respostaDeterministica &&
    !recuperacao?.entidades.length &&
    // A interpretação do ecossistema só tem precedência em pergunta de RESPONSABILIDADE ("quem cuida
    // do marketing?"); um fato específico (horário, prazo) sem registro continua sendo "sem registro".
    !(
      textoInterpretacao &&
      analise.frases.some((f) => perguntaDeResponsabilidade(f.frase))
    ) &&
    analise.frases.length > 0 &&
    analise.frases.every((f) => f.intencao === "consulta")
      ? analise.frases.map((f) =>
          perguntaSobreFatoDoProprietario(f.frase)
            ? "proprietario"
            : perguntaSobreFatoDaEmpresa(f.frase, empresas)
              ? "empresa"
              : null,
        )
      : [];
  const semRegistroDoProprietario =
    frasesSemRegistro.length && frasesSemRegistro.every(Boolean)
      ? frasesSemRegistro.includes("empresa")
        ? `Não encontrei registro sobre isso no conhecimento ${(() => {
            const citadas = contextosMencionados(texto, empresas).map(
              (c) => c.nome,
            );
            return citadas.length === 1
              ? `da ${citadas[0]}`
              : `de ${citadas.join(" e ")}`;
          })()} no Jardis. Isso não quer dizer que não exista ou que não tenha acontecido: só que ainda não foi informado. Se você souber, me conte e eu registro.`
        : "Não encontrei nenhum registro sobre isso na memória do Jardis. Isso não quer dizer que não exista: só que você ainda não me contou. Se quiser, me conte e eu guardo."
      : null;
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
      intencao: analise.principal,
      semRegistroDoProprietario: !!semRegistroDoProprietario,
      // O que ESTA resposta registrou: alvo de correções na próxima mensagem ("essa informação…").
      registro: {
        entidadeIds: [
          ...new Set(
            (aprendizado?.fatos ?? [])
              .filter((f) => f.acao === "criado" || f.acao === "atualizado")
              .map((f) => f.entidadeId)
              .filter(Boolean),
          ),
        ],
        fatoIds: (aprendizado?.fatos ?? [])
          .filter((f) => f.acao === "criado" || f.acao === "atualizado")
          .map((f) => f.fatoId)
          .filter(Boolean),
      },
      preferencias: preferencias.length,
      historicoEnviado: historico.length - 1,
      intencoes: analise.frases.map((f) => f.intencao),
      contextosEnvolvidos:
        interpretacao?.empresas ??
        (acesso.contexto ? [acesso.contexto.nome] : []),
      diagnostico: recuperacao?.diagnostico,
      aprendizadoMs: tAprendizado,
      preparoMs: Date.now() - t0,
    },
  };
  const respostaFinal =
    respostaDeterministica ??
    semRegistroDoProprietario ??
    (historicoBasta
      ? [nota, historicoComercial].filter(Boolean).join("\n\n")
      : null);
  return {
    filtrarPorFrase: !!avisoExecucao || querRegistrar,
    complemento: respostaFinal ? null : complemento,
    mensagens: [{ papel: "sistema", conteudo: sistema }, ...historico],
    respostaDeterministica: respostaFinal,
    nota: respostaFinal
      ? null
      : [nota, registrosMostrados ?? historicoComercial]
          .filter(Boolean)
          .join("\n\n") || null,
    metadados,
    aprendeu: efetivos.length > 0 || (aprendizado?.fatos.length ?? 0) > 0,
  };
}
