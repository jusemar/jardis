import "server-only";

import type { BancoJardis } from "@/db/connection";
import { normalizar } from "@/features/conhecimento/lib/texto";
import type {
  DiagnosticoFluxo,
  MensagemMotor,
  UsoTokens,
} from "@/features/motores/types/motor";
import { ErroMotor } from "@/features/motores/types/motor";
import type { DependenciasCentral } from "@/features/pesquisa/lib/central";
import {
  concluirUsoIA,
  type EscolhaMotor,
  escolherMotorConversa,
  textoSemAlternativa,
} from "@/features/plataforma/lib/provedores-ia";

import {
  type Busca,
  descreverBusca,
  type EstadoConversa,
  type EstadoDaPesquisa,
} from "./busca-conversa";
import type { PreparoConhecimento } from "./conhecimento-turno";
import { proximoEstado } from "./estado-turno";
import { filtroDoTurno } from "./higiene-resposta";
import {
  consultaDireta,
  CONTEUDO_A_PRODUZIR,
  type DecisaoTurno,
} from "./interpretar-turno";
import {
  blocoPesquisaDisponivel,
  buscaDoModelo,
  detectorDePedido,
  filtroDePromessas,
  temConteudo,
} from "./pedido-do-modelo";
import {
  avisoTelefones,
  fontesMarkdown,
  respostaPelosResultados,
  textoSemPesquisa,
} from "./pesquisa-conversa";
import {
  MAX_BLOCO_PESQUISA,
  type PesquisaDoTurno,
  pesquisarParaConversa,
} from "./pesquisa-conversa-servidor";
import type { Turno } from "./turno";

// COORDENAÇÃO DO TURNO (2026-12-13): a decisão já veio pronta de `interpretar-turno.ts`; aqui ela é executada,
// numa ordem só, e o que é dito ao usuário corresponde ao que aconteceu:
//   1. autorização, classificação dos dados e reserva do orçamento (já com espaço para os resultados);
//   2. pesquisa, quando decidida pelo código;
//   3. uma chamada ao modelo. Se ele pedir a busca que o código não reconheceu, volta ao 1 uma única vez;
//   4. promessas saem da resposta; se não sobrar resposta, o código responde com o que as fontes trazem;
//   5. fontes, avisos e estado da conversa, sempre do código.
// Nada aqui depende de a mensagem ter sido digitada ou falada.

export type DependenciasDaResposta = {
  db?: BancoJardis;
  /** Simulador do provedor de IA nos testes (nenhuma chamada real). */
  buscarIA?: typeof fetch;
  central?: DependenciasCentral;
};

/** O que aconteceu no turno, preenchido durante a execução (vale também quando ela é interrompida). */
export type Andamento = {
  escolha: EscolhaMotor | null;
  uso?: UsoTokens;
  diagnosticoFluxo?: DiagnosticoFluxo;
  pesquisa?: Record<string, unknown>;
  execucao: EstadoDaPesquisa;
  estadoConversa: EstadoConversa | null;
  /** Quem escreveu a resposta foi o código (nenhuma chamada ao provedor na última escolha). */
  respostaCodigo: boolean;
  /** Por que o código respondeu no lugar do modelo. */
  contingencia?: "promessa" | "sem_resposta" | "modelo_indisponivel";
  promessasRetiradas: number;
  /** O modelo pediu a pesquisa que o código não tinha reconhecido. */
  pedidoDoModelo: boolean;
  chamadas: number;
  inicioGeracao: number;
  /** O provedor falhou depois da pesquisa e o código respondeu: a falha é registrada como falha. */
  erroDoModelo?: unknown;
};

export const novoAndamento = (
  d: DecisaoTurno,
  anterior: Turno["buscaAnterior"],
): Andamento => ({
  escolha: null,
  execucao: "nao_iniciada",
  estadoConversa: proximoEstado(d, anterior),
  respostaCodigo: false,
  promessasRetiradas: 0,
  pedidoDoModelo: false,
  chamadas: 0,
  inicioGeracao: Date.now(),
});

export async function conduzirResposta(p: {
  turno: Turno;
  preparo: PreparoConhecimento;
  /** Texto mostrado e falado. */
  emitir: (delta: string) => void;
  /** Só na tela: fontes e avisos. */
  anexar: (texto: string) => void;
  etapa: (detalhe: string) => void;
  andamento: Andamento;
  deps?: DependenciasDaResposta;
}): Promise<void> {
  const { turno, preparo, etapa, andamento: a, deps = {} } = p;
  // Assunto novo: o pedido anterior não acompanha a mensagem.
  const emAndamento =
    preparo.decisao.relacao === "nova" ? undefined : turno.buscaAnterior;
  let dito = "";
  const emitir = (delta: string) => {
    dito += delta;
    p.emitir(delta);
  };
  const escolher = async (mensagens: MensagemMotor[], comPesquisa: boolean) => {
    a.escolha = await escolherMotorConversa({
      usuarioId: turno.escopo.usuarioId,
      contextoId: turno.escopo.contextoId,
      conversaId: turno.conversaId,
      mensagens,
      maxSaida: turno.opcoes.maxTokens,
      ...(comPesquisa && { folgaCaracteres: MAX_BLOCO_PESQUISA }),
      db: deps.db,
      buscar: deps.buscarIA,
    });
    if (!a.escolha.semAlternativa) return a.escolha;
    // Pedido com dado pessoal não fica guardado para a próxima mensagem.
    if (/dados "(?:pessoal|sensivel)"/.test(a.escolha.bloqueio ?? ""))
      a.estadoConversa = null;
    // Provedor selecionado bloqueado e nenhuma alternativa autorizada: nenhum modelo responde.
    emitir(
      a.chamadas
        ? `${separador()}Para responder eu precisaria pesquisar na internet, e isso não foi feito: ${a.escolha.bloqueio}.`
        : textoSemAlternativa(a.escolha),
    );
    return null;
  };
  // Texto a escrever para o usuário ("escreva um e-mail dizendo que vou pesquisar preços"): não é promessa.
  const conferirPromessas = !CONTEUDO_A_PRODUZIR.test(normalizar(turno.texto));

  /** Uma chamada ao modelo. Devolve a consulta, se ele a pediu, e o que sobrou de resposta. */
  const gerar = async (escolha: EscolhaMotor, aceitarPedido: boolean) => {
    const antes = dito.length;
    const doTurno = filtroDoTurno(emitir, preparo);
    const promessas = conferirPromessas
      ? filtroDePromessas((d) => doTurno.adicionar(d))
      : null;
    const pedido = detectorDePedido((d) =>
      promessas ? promessas.adicionar(d) : doTurno.adicionar(d),
    );
    a.uso = undefined;
    a.inicioGeracao = Date.now();
    a.chamadas++;
    try {
      for await (const delta of escolha.motor.conversarEmFluxo({
        mensagens: escolha.mensagens,
        sinal: turno.sinal,
        opcoes: turno.opcoes,
        aoUso: (u) => {
          a.uso = u;
        },
        aoDiagnosticoFluxo: (d) => {
          a.diagnosticoFluxo = d;
        },
      }))
        pedido.adicionar(delta);
    } finally {
      pedido.concluir();
      promessas?.concluir();
      doTurno.concluir();
      a.promessasRetiradas += promessas?.retiradas() ?? 0;
    }
    return {
      pediu: pedido.pediu(),
      consulta: aceitarPedido ? pedido.consulta() : null,
      prometeu: !!promessas?.retiradas(),
      texto: dito.slice(antes),
    };
  };

  let pedido: { consulta: string; busca: Busca } | null = preparo.pesquisar;
  if (!pedido) {
    // Depois de uma resposta com registros do Jardis, o modelo não escreve consultas: elas iriam à internet.
    const livre =
      preparo.podePedirPesquisa &&
      !preparo.mensagens.findLast((m) => m.papel === "assistente")?.interna &&
      turno.acesso.permissoes.has("tarefas:solicitar");
    const escolha = await escolher(
      livre
        ? antesDaPergunta(
            preparo.mensagens.filter((m) => !m.interna),
            blocoPesquisaDisponivel(emAndamento),
          )
        : preparo.mensagens,
      false,
    );
    if (!escolha) return;
    const r = await gerar(escolha, livre);
    // Pedido de pesquisa vale mesmo com um preâmbulo; promessa, só quando não sobrou resposta.
    const faltaPesquisar =
      (livre && r.consulta) ||
      ((r.prometeu || r.pediu) && !temConteudo(r.texto));
    if (!faltaPesquisar) {
      concluirTexto(r.texto);
      return;
    }
    // O modelo pediu a busca, ou só a prometeu: ela é feita agora, uma vez, com reserva própria.
    const busca = livre
      ? r.consulta
        ? buscaDoModelo(r.consulta, emAndamento)
        : buscaDaPromessa()
      : null;
    if (!busca) {
      a.contingencia = "promessa";
      emitir(
        `${separador()}Não fiz nenhuma pesquisa nem abri tarefa nesta mensagem. Diga o que você quer saber e, se for o caso, a cidade.`,
      );
      return;
    }
    a.pedidoDoModelo = true;
    await concluirUsoIA(
      escolha,
      {
        ok: true,
        latenciaMs: Date.now() - a.inicioGeracao,
        uso: a.uso,
        detalhe: { pediuPesquisa: true },
      },
      deps.db,
    ).catch((erro) =>
      console.error("[conversas] consumo", (erro as Error).message),
    );
    a.escolha = null;
    a.uso = undefined;
    pedido = {
      consulta:
        r.consulta && r.consulta.length > 12
          ? r.consulta
          : descreverBusca(busca),
      busca,
    };
  }

  const escolha = await escolher(preparo.mensagens, true);
  if (!escolha) return;
  const pesquisa = await pesquisarParaConversa(turno, pedido, etapa, {
    ...(deps.db && { db: deps.db }),
    ...deps.central,
  });
  a.pesquisa = pesquisa.metadados;
  a.execucao = pesquisa.estado;
  a.estadoConversa = proximoEstado(
    preparo.decisao.acao === "pesquisa"
      ? preparo.decisao
      : {
          acao: "pesquisa",
          ...pedido,
          relacao: preparo.decisao.relacao,
          firme: true,
        },
    turno.buscaAnterior,
    pesquisa.estado,
  );
  if (pesquisa.estado === "bloqueada") a.estadoConversa = null;
  if (pesquisa.respostaCodigo) {
    a.respostaCodigo = true;
    a.uso = { entrada: 0, saida: 0 }; // reserva liberada: nenhuma chamada ao provedor
    emitir(`${separador()}${pesquisa.respostaCodigo}`);
    anexarFontes(pesquisa);
    return;
  }
  // Os resultados entram depois de mascarados e dentro do espaço já reservado (MAX_BLOCO_PESQUISA).
  escolha.mensagens = antesDaPergunta(escolha.mensagens, pesquisa.bloco);
  if (dito.trim() && !/\s$/.test(dito)) emitir("\n\n");
  etapa("Pensando…");
  let r: Awaited<ReturnType<typeof gerar>> | null = null;
  const antes = dito.length;
  try {
    r = await gerar(escolha, false);
  } catch (erro) {
    // Com as fontes em mãos, a queda do modelo não deixa o usuário sem resposta.
    if (
      !pesquisa.resultados ||
      turno.sinal.aborted ||
      (erro instanceof ErroMotor && erro.codigo === "interrompido") ||
      temConteudo(dito.slice(antes))
    )
      throw erro;
    console.error("[conversas] modelo", (erro as Error).message);
    a.erroDoModelo = erro;
    a.contingencia = "modelo_indisponivel";
  }
  // Resposta curta é resposta ("Abre às 9h [1]."); só um "Claro!" antes da promessa, não.
  const respondeu =
    !!r &&
    (r.prometeu || r.pediu ? temConteudo(r.texto) : /[\p{L}\d]/u.test(r.texto));
  if (!r || !respondeu) {
    a.contingencia ??= r?.prometeu || r?.pediu ? "promessa" : "sem_resposta";
    if (pesquisa.resultados)
      emitir(
        `${separador()}${respostaPelosResultados(descreverBusca(pedido.busca), pesquisa.resultados, pesquisa.avaliacao, turno.modoVoz)}`,
      );
    else if (r?.prometeu || r?.pediu || !r?.texto.trim())
      emitir(
        `${separador()}${textoSemPesquisa(descreverBusca(pedido.busca), pesquisa.estado)}`,
      );
  }
  concluirTexto(dito);
  // Cidade pedida sem unidade comprovada: aviso e pergunta do código, também na fala.
  if (pesquisa.complemento) emitir(`\n\n${pesquisa.complemento}`);
  anexarFontes(pesquisa);

  function separador() {
    return dito.trim() && !/\n\s*$/.test(dito) ? "\n\n" : "";
  }
  function concluirTexto(texto: string) {
    if (preparo.complemento)
      emitir(
        `${texto.trim() && !/\s$/.test(dito) ? " " : ""}${preparo.complemento}`,
      );
  }
  function anexarFontes(x: PesquisaDoTurno) {
    const anexo = x.resultados
      ? [
          avisoTelefones(dito, x.resultados),
          fontesMarkdown(dito, x.resultados, x.mecanismo!),
        ]
          .filter(Boolean)
          .join("\n\n")
      : x.estado === "indisponivel" && !x.respostaCodigo
        ? "_Não consegui pesquisar na internet agora; a resposta acima não foi verificada em fontes atualizadas._"
        : "";
    if (anexo) p.anexar(`\n\n${anexo}`);
  }
  /** O modelo só prometeu: a busca sai da mensagem, com o pedido em andamento quando ela o continua. */
  function buscaDaPromessa() {
    const fala = consultaDireta(turno.texto);
    return buscaDoModelo(
      [emAndamento && descreverBusca(emAndamento.busca), fala]
        .filter(Boolean)
        .join(" ")
        .slice(0, 200),
      emAndamento,
    );
  }
}

/** Instruções e resultados entram logo antes da mensagem atual do usuário. */
const antesDaPergunta = (mensagens: MensagemMotor[], bloco: MensagemMotor) => [
  ...mensagens.slice(0, -1),
  bloco,
  ...mensagens.slice(-1),
];
