import { agendarProjecao } from "@/features/conhecimento/obsidian/laco";
import { prepararConhecimento } from "@/features/conversas/lib/conhecimento-turno";
import {
  filtroDeAlegacoes,
  filtroDeAlegacoesPorFrase,
  FRASE_SOBRE_RESPONSAVEL,
} from "@/features/conversas/lib/higiene-resposta";
import {
  concluirTurno,
  iniciarTurno,
  respostaDeErro,
} from "@/features/conversas/lib/turno";
import { iniciarTurnoDeConversa } from "@/features/motores/lib/fila-modelo";
import { interromperExecucao } from "@/features/motores/lib/limites";
import { limparResposta } from "@/features/motores/lib/motor-openjarvis";
import { obterMotorPadrao } from "@/features/motores/lib/registro-motores";
import {
  FilaDeFala,
  respostaNdjson,
} from "@/features/voz/lib/fala-progressiva";
import { contemEscritaNaoLatina } from "@/features/voz/lib/tratamento-texto";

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
    const motor = obterMotorPadrao();
    const t0 = Date.now();
    const fila = falar ? new FilaDeFala(enviar, turno.sinal, t0) : null;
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
          const filtro =
            preparo.filtrarPorFrase || preparo.complemento
              ? filtroDeAlegacoesPorFrase(
                  emitir,
                  preparo.complemento ? FRASE_SOBRE_RESPONSAVEL : undefined,
                )
              : filtroDeAlegacoes(emitir);
          for await (const delta of motor.conversarEmFluxo({
            mensagens: preparo.mensagens,
            sinal: turno.sinal,
            opcoes: turno.opcoes,
          }))
            filtro.adicionar(delta);
          filtro.concluir();
          if (preparo.complemento)
            emitir(
              `${texto.trim() && !/\s$/.test(texto) ? " " : ""}${preparo.complemento}`,
            );
        }
        const geracaoMs = Date.now() - t0;
        await fila?.concluir();
        const final = limparResposta(texto);
        resultado = final
          ? {
              conteudo: final,
              estado: "concluida",
              metadados: {
                motor: motor.id,
                modelo: motor.modelo,
                modo: "fluxo",
                ...extras,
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
              metadados: { motor: motor.id, erro: "resposta_invalida" },
            };
      } catch (erro) {
        const e = respostaDeErro(erro);
        const parcial = limparResposta(texto);
        // Interrompida: guarda o que já tinha sido dito (fiel ao que o usuário viu/ouviu).
        resultado = {
          conteudo:
            e.estado === "interrompida" && parcial ? parcial : e.conteudo,
          estado: e.estado,
          metadados: {
            motor: motor.id,
            modo: "fluxo",
            erro: e.codigo,
            primeiroTokenMs,
            ...extras,
          },
        };
        if (e.estado === "erro") enviar({ tipo: "erro", erro: e.conteudo });
      }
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
