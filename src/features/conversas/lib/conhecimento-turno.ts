import "server-only";

import { comEscopo } from "@/db/connection";
// Conhecimento num turno de conversa (texto ou voz): aprende com a mensagem do usuário (controlado),
// recupera automaticamente o que for relevante e monta o pedido ao motor. Se a mensagem for só uma
// informação a registrar, a resposta é DETERMINÍSTICA (não depende do modelo).
import {
  perguntaSobreCapacidade,
  responderCapacidade,
} from "@/features/agentes/lib/capacidades";
import {
  pedidoConfirmado,
  tratarPedidoDeAgente,
} from "@/features/agentes/lib/pedido-conversa";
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
  apontaParaRegistrosProprios,
  contextosMencionados,
  dependeDoHistorico,
  dominiosDaMensagem,
  ehContinuacao,
  ehListagem,
  frasesDe,
  intencaoDaFrase,
  INTENCOES_QUE_APRENDEM,
  interpretarSolicitacao,
  pedeAnalise,
  pedeConselhoOuOpiniao,
  pedeExplicacaoGeral,
  perguntaDeResponsabilidade,
  perguntaSobreFatoDaEmpresa,
  perguntaSobreFatoDoProprietario,
  semMolduraDePedido,
} from "@/features/conhecimento/lib/interpretar";
import { preferenciasRelevantes } from "@/features/conhecimento/lib/preferencias";
import {
  recuperarConhecimento,
  type ResultadoRecuperacao,
} from "@/features/conhecimento/lib/recuperar";
import { normalizar } from "@/features/conhecimento/lib/texto";
import type { ResultadoAprendizado } from "@/features/conhecimento/types/conhecimento";
import { extratorOllama } from "@/features/motores/lib/extrator-ollama";
import {
  descreverContextoAtivo,
  descreverEcossistema,
  montarBlocosDinamicos,
  montarPromptSistema,
} from "@/features/motores/lib/prompt-sistema";
import type { MensagemMotor } from "@/features/motores/types/motor";
import { lerConfiguracao } from "@/features/plataforma/lib/configuracoes-servidor";
import {
  perguntaSobreProvedor,
  textoSobreProvedor,
} from "@/features/plataforma/lib/pergunta-provedor";
import { resumoProvedoresIA } from "@/features/plataforma/lib/provedores-ia";

import {
  AFIRMACAO_DE_MEMORIA,
  FRASE_SOBRE_RESPONSAVEL,
  frasesDeResponsabilidade,
  negacaoDosRegistros,
  selecionarHistorico,
} from "./higiene-resposta";
import {
  type DecisaoTurno,
  interpretarTurno,
  NA_INTERNET,
  semEmpresaPropria,
} from "./interpretar-turno";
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
  /**
   * Frases do modelo a descartar (filtro por frase): quem é responsável, quando o código vai dizer, e a
   * negação global dos registros que o Jardis recuperou neste turno (o modelo não contradiz os registros).
   */
  descartar: RegExp[];
  /** A interpretação única do turno (texto ou voz). */
  decisao: DecisaoTurno;
  /** Pesquisa decidida pelo código para este turno; null = os registros respondem, ou não é caso de pesquisa. */
  pesquisar: Extract<DecisaoTurno, { acao: "pesquisa" }> | null;
  /** O modelo pode pedir uma pesquisa neste turno (nunca quando a mensagem trata de registros próprios). */
  podePedirPesquisa: boolean;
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

/** Atributos que só existem numa relação comercial registrada (preço e disponibilidade também são públicos). */
const CONDICOES_COMERCIAIS = new Set([
  "prazo_entrega",
  "pedido_minimo",
  "condicao_pagamento",
  "vencimento",
]);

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
  "Ainda não executo ações externas, como negociar, comprar, enviar mensagens ou publicar campanhas; nada foi feito. O que já faço é pesquisar informações públicas na internet aqui na conversa ou, se você pedir, em uma tarefa em segundo plano.";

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

/**
 * Complemento de busca: "quero comprar para revender" é critério, não ordem de execução nem registro. As
 * frases que consultam registros continuam consultas (a proteção dos dados internos não muda).
 */
function intencaoDeComplemento(
  a: ReturnType<typeof analisarIntencao>,
): ReturnType<typeof analisarIntencao> {
  const frases = a.frases.map((f) =>
    f.intencao === "consulta" ? f : { ...f, intencao: "conversa" as const },
  );
  return {
    ...a,
    frases,
    principal: a.principal === "consulta" ? "consulta" : "conversa",
    precisaResposta: true,
  };
}

export async function prepararConhecimento(
  turno: Turno,
): Promise<PreparoConhecimento> {
  const { acesso, texto } = turno;
  const t0 = Date.now();

  // Pergunta sobre o que o Jardis consegue fazer: resposta do CÓDIGO, pelo registro de agentes, estado
  // e permissões (não cria tarefa e não depende do modelo). "Você pode pesquisar fornecedores de X?"
  // com agente reconhecido continua sendo pedido educado (vai ao orquestrador).
  const frasesMsg = frasesDe(texto);
  // INTERPRETAÇÃO ÚNICA: pesquisa, pergunta antes, tarefa (só a pedido) ou modelo. Tudo abaixo segue esta
  // decisão; antes, tarefa, pesquisa, histórico e prompt decidiam cada um por si e se contradiziam.
  const decisao = interpretarTurno(texto, turno.buscaAnterior);
  const pedidoPublico = decisao.acao === "pesquisa" ? decisao : null;
  const doCodigo = (
    resposta: string,
    metadados: Record<string, unknown>,
    d: DecisaoTurno = {
      acao: "modelo",
      relacao: "social",
      podePedirPesquisa: false,
    },
  ): PreparoConhecimento => ({
    mensagens: [],
    respostaDeterministica: resposta,
    nota: null,
    metadados: { ...metadados, preparoMs: Date.now() - t0 },
    aprendeu: false,
    filtrarPorFrase: false,
    complemento: null,
    descartar: [],
    decisao: d,
    pesquisar: null,
    podePedirPesquisa: false,
  });

  // Qual IA responde / pedido de troca de provedor: resposta do CÓDIGO, pelo estado real.
  const sobreProvedor = perguntaSobreProvedor(texto);
  if (
    sobreProvedor &&
    frasesMsg.every(
      (f) => perguntaSobreProvedor(f) || intencaoDaFrase(f) === "conversa",
    )
  ) {
    const [provedores, cfgIA] = await Promise.all([
      resumoProvedoresIA(acesso.usuarioId).catch(() => []),
      lerConfiguracao(acesso.usuarioId, "ia").catch(() => null),
    ]);
    return doCodigo(
      textoSobreProvedor(
        sobreProvedor,
        texto,
        provedores,
        cfgIA?.alternativaLocal ?? false,
      ),
      { modo: "provedor", pergunta: sobreProvedor },
    );
  }
  // "Você consegue pesquisar na internet?" é pergunta sobre o Jardis; "você pode pesquisar distribuidores de
  // ração em Contagem?" é um pedido com assunto.
  const pedidoComAssunto =
    decisao.acao === "tarefa" ||
    decisao.acao === "esclarecer" ||
    !!pedidoPublico?.busca.produto ||
    !!pedidoPublico?.busca.lugares.length;
  if (
    !pedidoComAssunto &&
    frasesMsg.some(perguntaSobreCapacidade) &&
    frasesMsg.every(
      (f) => perguntaSobreCapacidade(f) || intencaoDaFrase(f) === "conversa",
    )
  ) {
    const c = await responderCapacidade(acesso, texto, turno.modoVoz);
    return doCodigo(c.resposta, c.metadados);
  }
  // Dúvida que muda o pedido (cidade ou palavra mal ouvida): pergunta curta do código, sem gastar busca.
  if (decisao.acao === "esclarecer")
    return doCodigo(decisao.pergunta, { modo: "esclarecimento" }, decisao);

  // Tarefa em segundo plano: só quando o usuário pede essa modalidade, ou confirma o pedido que o agente
  // devolveu com uma pergunta. O aviso de criação sai daqui, depois de gravada, com o endereço dela.
  const respostaAnterior = turno.historicoMensagens.findLast(
    (m) => m.papel === "assistente",
  )?.conteudo;
  if (decisao.acao === "tarefa" || pedidoConfirmado(texto, respostaAnterior)) {
    const pedido = await tratarPedidoDeAgente({
      acesso,
      texto: decisao.acao === "tarefa" ? decisao.texto : texto,
      conversaId: turno.conversaId,
      conversaContextoId: turno.escopo.contextoId,
      respostaAnterior,
    }).catch((erro) => {
      console.error("[agentes] orquestrador", (erro as Error).message);
      return {
        resposta:
          "Não consegui registrar a tarefa agora. Nenhuma pesquisa foi iniciada; tente de novo em instantes.",
        metadados: { modo: "orquestrador", decisao: "erro" },
      };
    });
    return doCodigo(
      pedido?.resposta ??
        "Não criei nenhuma tarefa: em segundo plano, por enquanto, só faço pesquisa de fornecedores. Diga o produto e a cidade que você quer, ou pergunte aqui mesmo e eu pesquiso na conversa.",
      pedido?.metadados ?? { modo: "orquestrador", decisao: "nenhum" },
      decisao.acao === "tarefa"
        ? decisao
        : { acao: "tarefa", texto, relacao: "continuacao" },
    );
  }

  // Uma correção ou um complemento do pedido em andamento não é conhecimento a guardar.
  const doPedidoPublico =
    !!pedidoPublico || ["correcao", "reuso"].includes(decisao.relacao);
  let aprendizado: ResultadoAprendizado | null = null;
  try {
    if (!doPedidoPublico)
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

  // Busca pública: os registros só têm a palavra quando o que se pergunta está neles (nome ou código exato;
  // sem pedido de lugar ou de internet, qualquer registro que responda). Senão, nada interno entra no turno.
  const exatos = recuperacao?.entidades.some((e) =>
    /menção exata|identificador/.test(e.motivo),
  );
  const registrosRespondem =
    !!recuperacao?.entidades.length &&
    !NA_INTERNET.test(normalizar(texto)) &&
    (exatos || !pedidoPublico?.firme);
  const pesquisar = pedidoPublico && !registrosRespondem ? pedidoPublico : null;
  if (pesquisar) recuperacao = null;

  const interpretacao =
    acesso.modo === "geral" && !pesquisar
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

  const analise = doPedidoPublico
    ? intencaoDeComplemento(analisarIntencao(texto))
    : analisarIntencao(texto);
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
    // Consulta, ou planejamento que também pede a lista ("quais tenho e qual priorizar?").
    (pergunta || analise.principal === "planejamento") &&
    // Listagem pedida ("quais…", "mostre…") ou consulta por TIPO ("meus fornecedores"): o código mostra.
    (ehListagem(texto) ||
      // Todos os registros vieram da consulta por TIPO ("meus fornecedores"); com entidade citada
      // ("o preço do kit da Distribuidora…") não é listagem.
      (!!recuperacao?.entidades.length &&
        recuperacao.entidades.every((e) =>
          e.motivo.startsWith("consulta por tipo"),
        ))) &&
    recuperacao?.texto
      ? `Pelos registros do Jardis:\n${recuperacao.texto}`
      : null;
  // Só listagem, sem pedido de análise e sem outro assunto na mensagem.
  const listagemPura =
    !!registrosMostrados &&
    analise.frases.length > 0 &&
    analise.frases.every((f) => f.intencao === "consulta") &&
    !pedeAnalise(texto);

  // Pergunta sobre QUEM é responsável por uma área ("qual empresa criaria a campanha?"): a resposta é
  // um fato do ecossistema, dita pelo CÓDIGO ao final; o modelo responde só ao restante.
  const complemento =
    !respostaDeterministica && pergunta && interpretacao
      ? frasesDeResponsabilidade(texto, interpretacao)
      : null;

  // Preferências duradouras do proprietário (aprendidas por memória): só as RELEVANTES a esta mensagem.
  let preferencias: string[] = [];
  if (acesso.permissoes.has("conhecimento:ler") && !pesquisar) {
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
  // A mensagem depende de conhecimento REGISTRADO? (domínio das empresas, fato do proprietário ou de
  // empresa citada). Só então o modelo recebe a orientação de consulta e o aviso de "nada encontrado";
  // perguntas gerais ("por que o céu é azul?") ficam livres deles.
  const empresasCtx = acesso.contextos.filter((c) => c.tipo === "empresa");
  // Uma palavra de domínio sozinha ("cliente", "vender") NÃO torna a mensagem empresarial: só conta numa
  // CONSULTA a registros que não seja pedido de conselho/opinião ("qual o preço do kit?" sim; "o que
  // acha de vender capas?" e "me ajude a escrever um e-mail para um cliente" não). Causa comprovada
  // (2026-12-06): esses casos recebiam regras de negócio, "nada encontrado" e "a Nooo cuida de vendas".
  // Palavra de domínio também NÃO basta numa consulta (2026-12-11, causa comprovada: "quais são os
  // distribuidores de produtos de informática em BH e Contagem? informe telefone e site" virava empresarial
  // só por "distribuidores/produtos/informática"). A consulta precisa dos registros quando APONTA para eles
  // (primeira pessoa, posse, cadastro, empresa citada) ou quando a recuperação trouxe registros que
  // respondem a ela. Sem isso é uma pergunta pública/geral: sem regras de negócio e sem "nada encontrado".
  const temRegistros = !!recuperacao?.entidades.length;
  const consultaDeDominio = pesquisar
    ? []
    : analise.frases.filter(
        (f) =>
          f.intencao === "consulta" &&
          !pedeConselhoOuOpiniao(semMolduraDePedido(f.frase)) &&
          // Explicação geral ("qual a diferença entre um distribuidor e um fabricante?") não é consulta a registros.
          !pedeExplicacaoGeral(f.frase) &&
          dominiosDaMensagem(f.frase).length > 0 &&
          (temRegistros ||
            apontaParaRegistrosProprios(f.frase) ||
            contextosMencionados(f.frase, empresasCtx).length > 0 ||
            // Condição comercial (prazo de entrega, pedido mínimo, pagamento, vencimento) só existe nos
            // registros da relação da empresa com terceiros: "qual o prazo de entrega do óleo 10W30?".
            atributosCitados(f.frase).some((a) => CONDICOES_COMERCIAIS.has(a))),
      );
  const precisaDeDados =
    !pesquisar &&
    (consultaDeDominio.length > 0 ||
      analise.frases.some(
        (f) =>
          perguntaSobreFatoDoProprietario(f.frase) ||
          perguntaSobreFatoDaEmpresa(f.frase, empresasCtx),
      ));
  // Na busca pública o nome da empresa não vai a lugar nenhum: não a torna empresarial.
  const empresaCitada =
    !pesquisar && contextosMencionados(texto, empresasCtx).length > 0;
  // Interpretação do ecossistema ("a Netviu cuida do marketing") só quando a mensagem trata das empresas:
  // empresa citada, pergunta de responsabilidade ou pedido de ação/planejamento.
  const usarInterpretacao =
    !!textoInterpretacao &&
    (empresaCitada ||
      analise.frases.some((f) => perguntaDeResponsabilidade(f.frase)) ||
      ["execucao", "autorizacao", "planejamento"].includes(analise.principal));
  // Mensagem EMPRESARIAL: só então entram as regras de negócio (conversa geral fica livre delas). O
  // contexto ativo de empresa já está no prompt fixo e, sozinho, não traz as regras a uma conversa casual.
  const empresarial =
    consultaDeDominio.some((f) =>
      dominiosDaMensagem(f.frase).some((d) => d !== "pessoal"),
    ) ||
    // Conhecimento recuperado de EMPRESA (um registro pessoal não traz regras de negócio).
    !!recuperacao?.entidades.some(
      (e) =>
        acesso.contextos.find((c) => c.nome === e.contexto)?.tipo !== "pessoal",
    ) ||
    usarInterpretacao ||
    empresaCitada ||
    ["execucao", "autorizacao"].includes(analise.principal) ||
    // Hipótese só é empresarial se tratar das empresas ("e se o fornecedor subir o preço?").
    (analise.principal === "hipotetica" &&
      dominiosDaMensagem(texto).some((d) => d !== "pessoal"));
  const dinamico = montarBlocosDinamicos({
    conhecimento: recuperacao?.texto ?? "",
    precisaDeDados,
    empresarial,
    ecossistema:
      acesso.modo === "geral"
        ? descreverEcossistema(acesso.contextos)
        : descreverContextoAtivo(acesso.contexto),
    intencao:
      analise.principal === "consulta" && !precisaDeDados && !recuperacao?.texto
        ? undefined
        : analise.principal,
    // Se o código vai dizer quem é responsável, o modelo não recebe o assunto (não o repete nem o erra).
    interpretacao:
      complemento || !usarInterpretacao ? undefined : textoInterpretacao,
    registro: nota,
    registrosMostrados: !!registrosMostrados || !!historicoComercial,
    responsabilidadeDita: !!complemento,
    preferencias,
  });
  // Sistema FIXO por conversa (o Ollama reaproveita o cache do prefixo: sistema + histórico); o que
  // muda a cada turno vai junto da mensagem atual, só no envio ao modelo (o histórico gravado não muda).
  const sistema = montarPromptSistema(escopoPrompt, turno.modoVoz);
  // O histórico segue a mesma decisão: pedido novo vai sozinho; correção, complemento e reuso levam a conversa.
  const depende =
    ["continuacao", "correcao", "reuso", "repeticao"].includes(
      decisao.relacao,
    ) ||
    (decisao.acao === "modelo" &&
      !decisao.mudouDeAssunto &&
      dependeDoHistorico(texto));
  const historico = selecionarHistorico(turno.historicoMensagens, depende);
  // "…para a Nooo": quem vai comprar não interessa à busca pública nem ao provedor.
  if (pesquisar && historico.length)
    historico[historico.length - 1] = {
      ...historico.at(-1)!,
      conteudo: semEmpresaPropria(texto),
    };
  const ultima = historico.at(-1);
  // Só a orientação de forma ("responda como hipótese"), sem nenhum dado do Jardis: não é conteúdo protegido.
  // Antes ela ia no mesmo bloco, e "me ajude a planejar uma viagem" era bloqueada como dado empresarial.
  const temDadosInternos =
    !!recuperacao?.texto ||
    !!preferencias.length ||
    precisaDeDados ||
    empresarial ||
    !!nota ||
    !!registrosMostrados ||
    !!historicoComercial ||
    !!complemento;
  if (dinamico && !temDadosInternos)
    historico.splice(-1, 0, { papel: "sistema", conteudo: dinamico });
  else if (dinamico && ultima?.papel === "usuario")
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
    !pesquisar &&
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
      listagem: registrosMostrados
        ? listagemPura
          ? "pura"
          : "com_analise"
        : undefined,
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
      // Pergunta e resposta tratam de dados do Jardis: não vão a provedor externo como histórico.
      interna:
        temDadosInternos ||
        querRegistrar ||
        !!semRegistroDoProprietario ||
        !!aprendizado?.fatos.length ||
        !!aprendizado?.esclarecimentos.length ||
        !!aprendizado?.correcoes?.length,
      decisao: pesquisar
        ? "pesquisa"
        : decisao.acao === "pesquisa"
          ? "registros"
          : decisao.acao,
      relacao: decisao.relacao,
      historicoEnviado: historico.length - 1,
      intencoes: analise.frases.map((f) => f.intencao),
      // Só as empresas de fato envolvidas na resposta (pergunta pública não "envolve" a Nooo nem a Netviu).
      contextosEnvolvidos:
        empresarial || usarInterpretacao
          ? (interpretacao?.empresas ??
            (acesso.contexto ? [acesso.contexto.nome] : []))
          : [],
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
      : null) ??
    // Listagem PURA ("mostre/quais são os meus clientes?"): a resposta são os registros, pelo código. O
    // complemento do modelo só repetia a lista ou a contradizia ("não há registros…", causa comprovada).
    (listagemPura
      ? [nota, registrosMostrados].filter(Boolean).join("\n\n")
      : null);
  const negacao = negacaoDosRegistros([
    ...new Set(recuperacao?.entidades.map((e) => e.tipo) ?? []),
  ]);
  return {
    decisao,
    pesquisar: respostaFinal ? null : pesquisar,
    podePedirPesquisa:
      !respostaFinal &&
      decisao.acao === "modelo" &&
      decisao.podePedirPesquisa &&
      !precisaDeDados &&
      !empresarial &&
      !querRegistrar,
    filtrarPorFrase: !!avisoExecucao || querRegistrar,
    complemento: respostaFinal ? null : complemento,
    descartar: respostaFinal
      ? []
      : [
          ...(complemento ? [FRASE_SOBRE_RESPONSAVEL] : []),
          ...(negacao ? [negacao] : []),
          // Turno empresarial sem nada gravado: o modelo não afirma ter algo na memória.
          ...(empresarial && !efetivos.length ? [AFIRMACAO_DE_MEMORIA] : []),
        ],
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
