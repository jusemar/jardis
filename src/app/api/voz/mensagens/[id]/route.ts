import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { comEscopo } from "@/db/connection";
import { mensagens } from "@/db/schema";
import {
  AcessoNegadoErro,
  exigirContexto,
} from "@/features/contextos/lib/exigir-contexto";
import { ErroVoz, sintetizar } from "@/features/voz/lib/servico-voz";
import { limparParaFala } from "@/features/voz/lib/tratamento-texto";

// Rota de integração com o serviço de voz (Kokoro local): devolve o WAV de uma resposta
// do Jardis já gravada. Exige sessão, vínculo com o contexto e mensagem visível pelo RLS.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = z.uuid().safeParse((await params).id);
  const contexto = new URL(request.url).searchParams.get("contexto") ?? "";
  if (!id.success)
    return Response.json({ erro: "id_invalido" }, { status: 400 });
  try {
    const acesso = await exigirContexto(contexto, "conversas:historico");
    const [mensagem] = await comEscopo(
      { usuarioId: acesso.usuarioId, contextoId: acesso.contexto.id },
      (tx) =>
        tx
          .select({ conteudo: mensagens.conteudo })
          .from(mensagens)
          .where(
            and(eq(mensagens.id, id.data), eq(mensagens.papel, "assistente")),
          ),
    );
    if (!mensagem)
      return Response.json({ erro: "nao_encontrada" }, { status: 404 });
    const texto = limparParaFala(mensagem.conteudo);
    if (!texto) return Response.json({ erro: "sem_texto" }, { status: 422 });
    const audio = await sintetizar(texto);
    return new Response(audio, {
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (erro) {
    if (erro instanceof AcessoNegadoErro)
      return Response.json({ erro: "acesso_negado" }, { status: 403 });
    if (erro instanceof ErroVoz)
      return Response.json({ erro: "voz_indisponivel" }, { status: 503 });
    throw erro;
  }
}
