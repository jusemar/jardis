import {
  concluirTurno,
  iniciarTurno,
  respostaDeErro,
} from "@/features/conversas/lib/turno";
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
// (iniciarTurno: vínculo, permissão, limites, histórico só desta conversa).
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
    const motor = obterMotorPadrao();
    const t0 = Date.now();
    const fila = falar ? new FilaDeFala(enviar, turno.sinal, t0) : null;
    let texto = "";
    let primeiroTokenMs: number | undefined;
    enviar({ tipo: "inicio", conversaId: turno.conversaId });
    try {
      let resultado: Parameters<typeof concluirTurno>[1];
      try {
        for await (const delta of motor.conversarEmFluxo({
          mensagens: turno.pedido,
          sinal: turno.sinal,
          opcoes: turno.opcoes,
        })) {
          primeiroTokenMs ??= Date.now() - t0;
          texto += delta;
          enviar({ tipo: "texto", delta });
          fila?.adicionar(delta);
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
                modelo: "qwen3.5:2b",
                modo: "fluxo",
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
          },
        };
        if (e.estado === "erro") enviar({ tipo: "erro", erro: e.conteudo });
      }
      const mensagem = await concluirTurno(turno, resultado);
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
      turno.liberar();
    }
  });
}
