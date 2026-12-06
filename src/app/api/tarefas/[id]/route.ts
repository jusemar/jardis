import { z } from "zod";

import { obterTarefaDoUsuario } from "@/features/agentes/queries/agentes.queries";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";

// Acompanhamento de uma tarefa (painel e conversa). Exige sessão; o RLS limita ao solicitante.
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success)
    return Response.json({ erro: "id_invalido" }, { status: 400 });
  const acesso = await obterAcesso();
  if (!acesso.permitido)
    return Response.json({ erro: "acesso_negado" }, { status: 401 });
  const tarefa = await obterTarefaDoUsuario(acesso, id.data);
  if (!tarefa)
    return Response.json({ erro: "nao_encontrada" }, { status: 404 });
  return Response.json(tarefa, { headers: { "Cache-Control": "no-store" } });
}
