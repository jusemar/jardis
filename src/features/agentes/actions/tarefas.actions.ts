"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { comEscopo } from "@/db/connection";
import { tarefas } from "@/db/schema";
import { aprovacoes } from "@/db/schema";
import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";

import { decidirAprovacao } from "../lib/aprovacoes";
import { permissoesNoContexto, primeiroEmEscopo } from "../lib/escopo-tarefas";
import { IncorporacaoInvalida, incorporarFornecedor } from "../lib/incorporar";
import { solicitarCancelamento } from "../lib/tarefas";

type Resultado = { ok: true; mensagem: string } | { ok: false; erro: string };

async function localizar(id: string) {
  const acesso = await obterAcesso();
  if (!acesso.permitido) return null;
  const achada = await primeiroEmEscopo(acesso, async (tx) => {
    const [t] = await tx
      .select({ id: tarefas.id, contextoId: tarefas.contextoId })
      .from(tarefas)
      .where(eq(tarefas.id, id));
    return t ?? null;
  });
  return achada ? { acesso, ...achada } : null;
}

/** Cancelar: só o solicitante (RLS) e com permissão de solicitar tarefas no contexto. */
export async function cancelarTarefa(id: string): Promise<Resultado> {
  if (!z.uuid().safeParse(id).success)
    return { ok: false, erro: "Tarefa inválida." };
  const l = await localizar(id);
  if (!l) return { ok: false, erro: "Tarefa não encontrada." };
  if (
    !permissoesNoContexto(l.acesso, l.valor.contextoId).has("tarefas:solicitar")
  )
    return { ok: false, erro: "Sem permissão." };
  const r = await comEscopo(l.escopo, (tx) => solicitarCancelamento(tx, id));
  await registrarAuditoria({
    usuarioId: l.acesso.usuario.id,
    contextoId: l.valor.contextoId,
    acao: "tarefa.cancelar",
    recurso: id,
    resultado: r.ok ? "permitido" : "negado",
    detalhes: r,
  });
  revalidatePath("/admin/tarefas");
  if (!r.ok)
    return {
      ok: false,
      erro:
        r.motivo === "ja_finalizada"
          ? "A tarefa já terminou."
          : "Tarefa não encontrada.",
    };
  return {
    ok: true,
    mensagem:
      r.estado === "cancelada"
        ? "Tarefa cancelada."
        : "Cancelamento solicitado; a execução para na próxima etapa.",
  };
}

/** Guardar um fornecedor do resultado no conhecimento (decisão do usuário; informação de terceiro). */
export async function incorporarFornecedorAoConhecimento(
  id: string,
  indice: number,
): Promise<Resultado> {
  if (
    !z.uuid().safeParse(id).success ||
    !Number.isInteger(indice) ||
    indice < 0
  )
    return { ok: false, erro: "Pedido inválido." };
  const l = await localizar(id);
  if (!l) return { ok: false, erro: "Tarefa não encontrada." };
  try {
    const r = await incorporarFornecedor({
      usuarioId: l.acesso.usuario.id,
      permissoes: permissoesNoContexto(l.acesso, l.valor.contextoId),
      escopo: l.escopo,
      tarefaId: id,
      indice,
    });
    await registrarAuditoria({
      usuarioId: l.acesso.usuario.id,
      contextoId: l.valor.contextoId,
      acao: "tarefa.incorporar_conhecimento",
      recurso: id,
      resultado: "permitido",
      detalhes: {
        indice,
        fatos: r.fatos.map((f) => ({ acao: f.acao, atributo: f.atributo })),
      },
    });
    const criados = r.fatos.filter(
      (f) => f.acao === "criado" || f.acao === "atualizado",
    ).length;
    const conflitos = r.fatos.filter((f) => f.acao === "conflito").length;
    return {
      ok: true,
      mensagem: `${criados} informação(ões) registrada(s) como “informação de terceiro”${conflitos ? `; ${conflitos} divergência(s) com o que já estava registrado ficou(aram) como conflito, sem sobrescrever` : ""}.`,
    };
  } catch (erro) {
    if (erro instanceof IncorporacaoInvalida)
      return { ok: false, erro: erro.message };
    console.error("[agentes] incorporar", (erro as Error).message);
    return { ok: false, erro: "Não foi possível registrar agora." };
  }
}

/** Decisão humana sobre uma aprovação específica (só o responsável, com `aprovacoes:decidir`). */
export async function decidirAprovacaoAcao(
  id: string,
  decisao: "aprovada" | "negada",
): Promise<Resultado> {
  if (
    !z.uuid().safeParse(id).success ||
    !["aprovada", "negada"].includes(decisao)
  )
    return { ok: false, erro: "Pedido inválido." };
  const acesso = await obterAcesso();
  if (!acesso.permitido) return { ok: false, erro: "Sessão inválida." };
  const achada = await primeiroEmEscopo(acesso, async (tx) => {
    const [a] = await tx.select().from(aprovacoes).where(eq(aprovacoes.id, id));
    return a ?? null;
  });
  if (!achada) return { ok: false, erro: "Aprovação não encontrada." };
  if (
    !permissoesNoContexto(acesso, achada.valor.contextoId).has(
      "aprovacoes:decidir",
    )
  )
    return {
      ok: false,
      erro: "Sem permissão para decidir aprovações nesta empresa.",
    };
  const r = await comEscopo(achada.escopo, (tx) =>
    decidirAprovacao(tx, id, decisao, acesso.usuario.id),
  );
  await registrarAuditoria({
    usuarioId: acesso.usuario.id,
    contextoId: achada.valor.contextoId,
    acao: `aprovacao.${decisao}`,
    recurso: id,
    resultado: r ? "permitido" : "negado",
  });
  return r
    ? { ok: true, mensagem: decisao === "aprovada" ? "Aprovada." : "Negada." }
    : { ok: false, erro: "Aprovação expirada ou já decidida." };
}
