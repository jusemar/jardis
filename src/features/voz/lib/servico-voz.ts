import "server-only";

import { z } from "zod";

// Voz LOCAL reaproveitada do OpenJarvis (executor do Jardis): Faster-Whisper small (GPU)
// e Kokoro pf_dora (CPU), aprovados pelo proprietário. Nenhum áudio sai da máquina.
function urlBase() {
  const url = process.env.JARDIS_VOZ_URL ?? "http://127.0.0.1:8740";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url))
    throw new Error("Serviço de voz fora do localhost recusado.");
  return url;
}

export class ErroVoz extends Error {}

export async function saudeVoz() {
  try {
    const r = await fetch(`${urlBase()}/v1/speech/health`, {
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    const d = (await r.json()) as { available?: boolean };
    return { disponivel: r.ok && d.available === true };
  } catch {
    return { disponivel: false };
  }
}

const esquemaTranscricao = z.object({
  text: z.string(),
  duration_seconds: z.number().nullable().optional(),
});

export async function transcrever(
  audio: Blob,
  extensao: "webm" | "ogg" | "wav",
) {
  const corpo = new FormData();
  corpo.append("file", audio, `fala.${extensao}`);
  corpo.append("language", "pt");
  const r = await fetch(`${urlBase()}/v1/speech/transcribe`, {
    method: "POST",
    body: corpo,
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  }).catch(() => null);
  if (!r?.ok) throw new ErroVoz("Transcrição indisponível.");
  const dados = esquemaTranscricao.safeParse(await r.json());
  if (!dados.success) throw new ErroVoz("Resposta de transcrição inválida.");
  return {
    texto: dados.data.text,
    duracaoSegundos: dados.data.duration_seconds ?? null,
  };
}

export async function sintetizar(texto: string): Promise<ArrayBuffer> {
  const r = await fetch(`${urlBase()}/v1/speech/synthesize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: texto }),
    signal: AbortSignal.timeout(90_000),
    cache: "no-store",
  }).catch(() => null);
  if (!r?.ok) throw new ErroVoz("Síntese de voz indisponível.");
  return r.arrayBuffer();
}
