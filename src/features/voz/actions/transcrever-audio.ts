"use server";

import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import { AcessoNegadoErro } from "@/features/contextos/lib/exigir-contexto";
import { exigirEscopoConversa } from "@/features/contextos/lib/exigir-escopo-conversa";

import { ErroVoz, transcrever } from "../lib/servico-voz";
import { filtrarTranscricao } from "../lib/tratamento-texto";
import { dicaDeVocabulario } from "../lib/vozes-texto";

const TAMANHO_MAXIMO = 3 * 1024 * 1024; // ~3 MB (bem acima de 60 s de Opus)
const TIPOS = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
} as const;

export type ResultadoTranscricao =
  | { ok: true; texto: string }
  | { ok: false; erro: string; motivo?: "sem_fala" };

/** Recebe o áudio gravado no navegador e devolve o texto em PT-BR (Faster-Whisper local). */
export async function transcreverAudio(
  dados: FormData,
): Promise<ResultadoTranscricao> {
  const contexto = String(dados.get("contexto") ?? "");
  const audio = dados.get("audio");
  try {
    const acesso = await exigirEscopoConversa(contexto, "conversas:usar");
    if (!(audio instanceof Blob) || audio.size === 0)
      return { ok: false, erro: "Nenhum áudio recebido." };
    if (audio.size > TAMANHO_MAXIMO)
      return { ok: false, erro: "Áudio longo demais." };
    const tipo = audio.type.split(";")[0] as keyof typeof TIPOS;
    if (!(tipo in TIPOS))
      return { ok: false, erro: "Formato de áudio não suportado." };

    const inicio = Date.now();
    // Dica: Jardis + empresas que ESTE usuário pode ver + termos comerciais (nunca as de outros).
    const dica = dicaDeVocabulario(acesso.contextos.map((c) => c.nome));
    const { texto } = await transcrever(audio, TIPOS[tipo], dica);
    const filtrado = filtrarTranscricao(texto);
    await registrarAuditoria({
      usuarioId: acesso.usuarioId,
      contextoId: acesso.contexto?.id ?? null,
      acao: "voz.transcricao",
      resultado: "permitido",
      detalhes: {
        bytes: audio.size,
        duracaoMs: Date.now() - inicio,
        descartada: !filtrado,
        dicaVocabulario: true,
      },
    });
    if (!filtrado)
      // Silêncio, ruído ou alucinação conhecida: não é erro, só não houve fala válida.
      return { ok: false, motivo: "sem_fala", erro: "Nenhuma fala detectada." };
    return { ok: true, texto: filtrado };
  } catch (erro) {
    if (erro instanceof AcessoNegadoErro)
      return { ok: false, erro: "Acesso negado a este contexto." };
    if (erro instanceof ErroVoz)
      return { ok: false, erro: "Serviço de voz indisponível." };
    console.error("[voz] transcrição", erro);
    return { ok: false, erro: "Falha na transcrição." };
  }
}
