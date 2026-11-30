import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";
import { ErroVoz, sintetizar } from "@/features/voz/lib/servico-voz";
import { AVISO_PROCESSANDO } from "@/features/voz/lib/tratamento-texto";

// Aviso curto falado ("Um instante.") enquanto o Jardis processa. Sintetizado uma vez
// e guardado em memória (frase fixa, sem dado de contexto).
const global = globalThis as unknown as { __jardisAviso?: ArrayBuffer };

export async function GET() {
  const acesso = await obterAcesso();
  if (!acesso.permitido)
    return Response.json({ erro: "nao_autenticado" }, { status: 401 });
  try {
    global.__jardisAviso ??= await sintetizar(AVISO_PROCESSANDO);
    return new Response(global.__jardisAviso.slice(0), {
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (erro) {
    if (erro instanceof ErroVoz)
      return Response.json({ erro: "voz_indisponivel" }, { status: 503 });
    throw erro;
  }
}
