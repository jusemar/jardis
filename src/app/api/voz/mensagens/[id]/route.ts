import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { comEscopo } from "@/db/connection";
import { mensagens } from "@/db/schema";
import { AcessoNegadoErro } from "@/features/contextos/lib/exigir-contexto";
import {
  escopoBanco,
  exigirEscopoConversa,
} from "@/features/contextos/lib/exigir-escopo-conversa";
import {
  FilaDeFala,
  respostaNdjson,
} from "@/features/voz/lib/fala-progressiva";
import { vozConfigurada } from "@/features/voz/lib/vozes";

// Botão "Ouvir": fala uma resposta JÁ GRAVADA, também por segmentos (o 1º toca enquanto os
// seguintes são sintetizados). Exige sessão, vínculo com o contexto e mensagem visível (RLS).
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = z.uuid().safeParse((await params).id);
  const contexto = new URL(request.url).searchParams.get("contexto") ?? "";
  if (!id.success)
    return Response.json({ erro: "id_invalido" }, { status: 400 });
  let conteudo: string;
  let usuarioId: string;
  try {
    const acesso = await exigirEscopoConversa(contexto, "conversas:historico");
    usuarioId = acesso.usuarioId;
    const [mensagem] = await comEscopo(escopoBanco(acesso), (tx) =>
      tx
        .select({ conteudo: mensagens.conteudo })
        .from(mensagens)
        .where(
          and(eq(mensagens.id, id.data), eq(mensagens.papel, "assistente")),
        ),
    );
    if (!mensagem)
      return Response.json({ erro: "nao_encontrada" }, { status: 404 });
    conteudo = mensagem.conteudo;
  } catch (erro) {
    if (erro instanceof AcessoNegadoErro)
      return Response.json({ erro: "acesso_negado" }, { status: 403 });
    throw erro;
  }

  return respostaNdjson(async (enviar) => {
    const t0 = Date.now();
    const fila = new FilaDeFala(
      enviar,
      request.signal,
      t0,
      await vozConfigurada(usuarioId),
    );
    enviar({ tipo: "inicio", fluxo: fila.id });
    fila.adicionar(conteudo);
    await fila.concluir();
    enviar({
      tipo: "fim",
      metricas: {
        primeiroAudioMs: fila.primeiroAudioMs,
        totalMs: Date.now() - t0,
      },
    });
  });
}
