import { agendarProjecao } from "@/features/conhecimento/obsidian/laco";
import { prepararConhecimento } from "@/features/conversas/lib/conhecimento-turno";
import { filtroDoTurno } from "@/features/conversas/lib/higiene-resposta";
import {
  blocoPesquisa,
  blocoPesquisaIndisponivel,
  fontesMarkdown,
  pedidoDePesquisa,
} from "@/features/conversas/lib/pesquisa-conversa";
import {
  concluirTurno,
  iniciarTurno,
  respostaDeErro,
} from "@/features/conversas/lib/turno";
import { classificarDados } from "@/features/motores/lib/envio-minimo";
import { iniciarTurnoDeConversa } from "@/features/motores/lib/fila-modelo";
import { interromperExecucao } from "@/features/motores/lib/limites";
import { limparResposta } from "@/features/motores/lib/motor-openjarvis";
import type {
  DetalheErroProvedor,
  UsoTokens,
} from "@/features/motores/types/motor";
import { pesquisar } from "@/features/pesquisa/lib/central";
import type { ResultadoPesquisa } from "@/features/pesquisa/lib/tipos";
import {
  concluirUsoIA,
  type EscolhaMotor,
  escolherMotorConversa,
  textoSemAlternativa,
} from "@/features/plataforma/lib/provedores-ia";
import {
  FilaDeFala,
  respostaNdjson,
} from "@/features/voz/lib/fala-progressiva";
import { contemEscritaNaoLatina } from "@/features/voz/lib/tratamento-texto";
import { vozConfigurada } from "@/features/voz/lib/vozes";

// Resposta PROGRESSIVA (texto em tempo real + fala por segmentos). Rota de integração com o
// motor e a voz: exige sessão (middleware) e passa pelas mesmas regras da ação de texto
// (iniciarTurno: vínculo ou autorização transversal, permissão, limites, histórico só desta conversa).
// Etapa 11: antes do motor, o Jardis aprende com a mensagem (controlado) e recupera o conhecimento.
export async function POST(request: Request) {
  const entrada = (await request.json().catch(() => null)) as {
    falar?: unknown;
    origem?: unknown;
  } | null;
  const falar = entrada?.falar === true;
  const inicio = await iniciarTurno(entrada, {
    modoVoz: entrada?.origem === "voz",
  });
  if (!inicio.ok)
    return Response.json(
      { erro: inicio.erro, conversaId: inicio.conversaId },
      { status: 400 },
    );
  const { turno } = inicio;
  // O navegador fechou a conexão (interromper / falar por cima) → cancela geração e síntese.
  request.signal.addEventListener("abort", () =>
    interromperExecucao(turno.escopo.usuarioId),
  );

  return respostaNdjson(async (enviar) => {
    // Coordenação do modelo local: a conversa (texto e voz) tem prioridade sobre os agentes.
    const encerrarTurnoModelo = iniciarTurnoDeConversa();
    // Motor do turno: o local por padrão; um provedor externo só com autorização, credencial,
    // preço com fonte, dados permitidos e reserva de orçamento (provedores-ia.ts).
    let escolha: EscolhaMotor | null = null;
    let uso: UsoTokens | undefined;
    let erroProvedor: DetalheErroProvedor | undefined;
    let pesquisaFeita: Record<string, unknown> | undefined;
    let tGeracao = 0;
    const t0 = Date.now();
    const fila = falar
      ? new FilaDeFala(
          enviar,
          turno.sinal,
          t0,
          await vozConfigurada(turno.escopo.usuarioId),
        )
      : null;
    let texto = "";
    let primeiroTokenMs: number | undefined;
    enviar({
      tipo: "inicio",
      conversaId: turno.conversaId,
      ...(fila ? { fluxo: fila.id } : {}),
    });
    let aprendeu = false;
    try {
      let resultado: Parameters<typeof concluirTurno>[1];
      let extras: Record<string, unknown> = {};
      try {
        enviar({ tipo: "etapa", detalhe: "Consultando o conhecimento…" });
        const preparo = await prepararConhecimento(turno);
        aprendeu = preparo.aprendeu;
        extras = preparo.metadados;
        const emitir = (delta: string) => {
          primeiroTokenMs ??= Date.now() - t0;
          texto += delta;
          enviar({ tipo: "texto", delta });
          fila?.adicionar(delta);
        };
        if (preparo.respostaDeterministica) {
          // Só registro/esclarecimento: resposta pronta, sem o modelo (não depende do 2B).
          emitir(preparo.respostaDeterministica);
        } else {
          if (preparo.nota) emitir(`${preparo.nota}\n\n`);
          enviar({ tipo: "etapa", detalhe: "Pensando…" });
          const filtro = filtroDoTurno(emitir, preparo);
          escolha = await escolherMotorConversa({
            usuarioId: turno.escopo.usuarioId,
            contextoId: turno.escopo.contextoId,
            conversaId: turno.conversaId,
            mensagens: preparo.mensagens,
            maxSaida: turno.opcoes.maxTokens,
          });
          if (escolha.semAlternativa) {
            // Provedor selecionado bloqueado e nenhuma alternativa autorizada: nenhum modelo responde.
            emitir(textoSemAlternativa(escolha));
          } else {
            const pesquisa = await pesquisarParaConversa(turno, (detalhe) =>
              enviar({ tipo: "etapa", detalhe }),
            );
            pesquisaFeita = pesquisa?.metadados;
            if (pesquisa) {
              // Antes da mensagem atual do usuário (a última), depois das instruções e do histórico.
              const m = escolha.mensagens;
              escolha.mensagens = [
                ...m.slice(0, -1),
                pesquisa.bloco,
                ...m.slice(-1),
              ];
            }
            tGeracao = Date.now();
            for await (const delta of escolha.motor.conversarEmFluxo({
              mensagens: escolha.mensagens,
              sinal: turno.sinal,
              opcoes: turno.opcoes,
              aoUso: (u) => {
                uso = u;
              },
            }))
              filtro.adicionar(delta);
            filtro.concluir();
            if (preparo.complemento)
              emitir(
                `${texto.trim() && !/\s$/.test(texto) ? " " : ""}${preparo.complemento}`,
              );
            // Fontes e aviso de falha: do CÓDIGO, só na tela (não vão para a fala).
            const anexo = pesquisa?.resultados
              ? fontesMarkdown(texto, pesquisa.resultados, pesquisa.mecanismo!)
              : pesquisa
                ? "_Não consegui pesquisar na internet agora; a resposta acima não foi verificada em fontes atualizadas._"
                : "";
            if (anexo) {
              const delta = `\n\n${anexo}`;
              texto += delta;
              enviar({ tipo: "texto", delta });
            }
          }
        }
        const geracaoMs = Date.now() - t0;
        await fila?.concluir();
        const final = limparResposta(texto);
        resultado = final
          ? {
              conteudo: final,
              estado: "concluida",
              metadados: {
                ...metadadosMotor(escolha),
                modo: "fluxo",
                ...extras,
                ...(pesquisaFeita && { pesquisa: pesquisaFeita }),
                duracaoMs: geracaoMs,
                primeiroTokenMs,
                primeiroAudioMs: fila?.primeiroAudioMs,
                segmentosAudio: fila?.segmentos,
                ...(contemEscritaNaoLatina(final) && { idiomaSuspeito: true }),
              },
            }
          : {
              conteudo: respostaDeErro(null).conteudo,
              estado: "erro",
              metadados: {
                ...metadadosMotor(escolha),
                erro: "resposta_invalida",
              },
            };
      } catch (erro) {
        const e = respostaDeErro(erro);
        erroProvedor = e.detalhe;
        if (e.detalhe)
          console.error(
            "[conversas] provedor",
            escolha?.provedor,
            escolha?.motor.modelo,
            JSON.stringify(e.detalhe),
          );
        const parcial = limparResposta(texto);
        // Interrompida: guarda o que já tinha sido dito (fiel ao que o usuário viu/ouviu).
        resultado = {
          conteudo:
            e.estado === "interrompida" && parcial ? parcial : e.conteudo,
          estado: e.estado,
          metadados: {
            ...metadadosMotor(escolha),
            modo: "fluxo",
            erro: e.codigo,
            ...(e.detalhe && { erroProvedor: e.detalhe }),
            primeiroTokenMs,
            ...extras,
          },
        };
        if (e.estado === "erro") enviar({ tipo: "erro", erro: e.conteudo });
      }
      if (escolha && !escolha.semAlternativa)
        await concluirUsoIA(escolha, {
          ok: resultado.estado === "concluida",
          latenciaMs: Date.now() - tGeracao,
          uso,
          detalhe: {
            estadoTurno: resultado.estado,
            ...(erroProvedor && { erroProvedor }),
          },
        }).catch((erro) =>
          console.error("[conversas] consumo", (erro as Error).message),
        );
      const mensagem = await concluirTurno(turno, resultado);
      if (aprendeu) agendarProjecao(); // Obsidian atualizado em segundo plano
      enviar({
        tipo: "fim",
        mensagem,
        metricas: {
          primeiroTokenMs,
          primeiroAudioMs: fila?.primeiroAudioMs,
          totalMs: Date.now() - t0,
        },
      });
    } catch (erro) {
      console.error("[conversas] fluxo", (erro as Error).message);
      enviar({ tipo: "erro", erro: "Falha ao processar a mensagem." });
    } finally {
      encerrarTurnoModelo();
      turno.liberar();
    }
  });
}

/** Quem respondeu (auditoria e interface). Resposta só do código: motor "codigo", sem modelo. */
function metadadosMotor(escolha: EscolhaMotor | null) {
  if (!escolha) return { motor: "codigo" };
  if (escolha.semAlternativa)
    return {
      motor: "codigo",
      provedorSolicitado: escolha.solicitado,
      modeloSolicitado: escolha.modeloSolicitado,
      bloqueioProvedor: escolha.bloqueio,
      semAlternativa: true,
    };
  return {
    motor: escolha.motor.id,
    modelo: escolha.motor.modelo,
    provedor: escolha.provedor,
    ...(escolha.bloqueio && {
      provedorSolicitado: escolha.solicitado,
      modeloSolicitado: escolha.modeloSolicitado,
      bloqueioProvedor: escolha.bloqueio,
    }),
  };
}

/**
 * Pesquisa geral da conversa pela CENTRAL (SerpApi na franquia → DuckDuckGo), quando a mensagem pede ou
 * precisa de informação atual. Nunca com dados pessoais/sensíveis na consulta. Contexto da telemetria e do
 * cache: o da conversa; na conversa Geral, o pessoal do proprietário. Exige a mesma permissão das pesquisas
 * por agente (tarefas:solicitar). null = não pesquisou (não era o caso); sem resultados = falhou.
 */
async function pesquisarParaConversa(
  turno: Parameters<typeof prepararConhecimento>[0],
  etapa: (detalhe: string) => void,
): Promise<{
  bloco: ReturnType<typeof blocoPesquisa>;
  resultados: ResultadoPesquisa[] | null;
  mecanismo: ResultadoPesquisa["mecanismo"] | null;
  metadados: Record<string, unknown>;
} | null> {
  const pedido = pedidoDePesquisa(turno.texto);
  if (!pedido || !turno.acesso.permissoes.has("tarefas:solicitar")) return null;
  const classe = classificarDados([
    { papel: "usuario", conteudo: pedido.consulta },
  ]);
  if (classe === "sensivel" || classe === "pessoal") return null;
  const contextoId =
    turno.escopo.contextoId ??
    turno.acesso.contextos.find((c) => c.tipo === "pessoal")?.id ??
    turno.acesso.contextos[0]?.id;
  if (!contextoId) return null;
  etapa("Pesquisando na internet…");
  const r = await pesquisar({
    consulta: pedido.consulta,
    maximo: 6,
    usuarioId: turno.escopo.usuarioId,
    contextoId,
    conversaId: turno.conversaId,
    sinal: turno.sinal,
  }).catch((erro) => ({
    ok: false as const,
    erro: (erro as Error).message,
    tentativas: [],
    ms: 0,
  }));
  if (!r.ok || !r.resultados.length) {
    return {
      bloco: blocoPesquisaIndisponivel(),
      resultados: null,
      mecanismo: null,
      metadados: {
        consulta: pedido.consulta,
        ok: false,
        erro: r.ok ? "sem resultados" : r.erro,
      },
    };
  }
  const resultados = r.resultados.slice(0, 6);
  return {
    bloco: blocoPesquisa(pedido.consulta, resultados, {
      modoVoz: turno.modoVoz,
      hoje: new Date().toISOString().slice(0, 10),
    }),
    resultados,
    mecanismo: r.mecanismo,
    metadados: {
      consulta: pedido.consulta,
      ok: true,
      provedor: r.provedor,
      mecanismo: r.mecanismo,
      cache: r.cache,
      fontes: resultados.map((x) => x.url),
      ...(r.injecao.length && { injecao: r.injecao }),
    },
  };
}
