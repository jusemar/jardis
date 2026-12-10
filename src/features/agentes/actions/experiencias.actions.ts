"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { tarefas } from "@/db/schema";
import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";

import { primeiroEmEscopo } from "../lib/escopo-tarefas";
import { decidirExperiencia, registrarExperiencia } from "../lib/experiencias";
import { TIPOS_EXPERIENCIA } from "../types/agente";

// Memória profissional dos agentes: só o PROPRIETÁRIO registra e decide (servidor + RLS). Registrar
// cria uma PROPOSTA; só a aprovação faz a correção valer nas próximas tarefas. Tudo auditado.

type Resultado = { ok: true; mensagem: string } | { ok: false; erro: string };

async function proprietario() {
  const acesso = await obterAcesso();
  return acesso.permitido && acesso.papel === "proprietario" ? acesso : null;
}

const esquemaCorrecao = z.object({
  tarefaId: z.uuid(),
  nome: z.string().trim().min(3).max(120),
  url: z.string().url().max(500),
  /** Tipo correto (ou "excluir": a empresa não serve para pedidos deste tipo). */
  classificacao: z.enum([
    "fabricante",
    "distribuidor",
    "atacadista",
    "importador",
    "varejista",
    "prestador",
    "representante",
    "excluir",
  ]),
  observacao: z.string().trim().max(400).default(""),
});

/** Correção do proprietário sobre uma empresa de um resultado (vira proposta para aprovação). */
export async function registrarCorrecaoAcao(
  bruto: z.input<typeof esquemaCorrecao>,
): Promise<Resultado> {
  const acesso = await proprietario();
  if (!acesso) return { ok: false, erro: "Só o proprietário corrige agentes." };
  const p = esquemaCorrecao.safeParse(bruto);
  if (!p.success) return { ok: false, erro: "Correção inválida." };
  const t = await primeiroEmEscopo(acesso, async (tx) => {
    const [x] = await tx
      .select({
        id: tarefas.id,
        agente: tarefas.agente,
        contextoId: tarefas.contextoId,
      })
      .from(tarefas)
      .where(eq(tarefas.id, p.data.tarefaId));
    return x ?? null;
  });
  if (!t) return { ok: false, erro: "Tarefa não encontrada." };
  let dominio: string | undefined;
  try {
    const h = new URL(p.data.url).hostname.replace(/^www\./, "").toLowerCase();
    // Redes e fichas são compartilhadas por muitas empresas: a correção vale pelo nome.
    if (!/(instagram|facebook|waze|google|linkedin|tiktok|youtube)\./.test(h))
      dominio = h;
  } catch {
    /* sem domínio: vale pelo nome */
  }
  const excluir = p.data.classificacao === "excluir";
  const conteudo = excluir
    ? `${p.data.nome} não atende pedidos deste tipo.${p.data.observacao ? ` ${p.data.observacao}` : ""}`
    : `${p.data.nome} é ${p.data.classificacao}.${p.data.observacao ? ` ${p.data.observacao}` : ""}`;
  try {
    const e = await registrarExperiencia(acesso.usuario.id, {
      agente: t.valor.agente,
      tipo: "correcao",
      conteudo,
      efeito: {
        ...(dominio ? { dominio } : {}),
        nome: p.data.nome,
        ...(excluir
          ? { excluir: true }
          : { classificacao: p.data.classificacao }),
      },
      contextoId: null,
      tarefaId: t.valor.id,
    });
    await registrarAuditoria({
      usuarioId: acesso.usuario.id,
      contextoId: t.valor.contextoId,
      acao: "agente.experiencia.proposta",
      recurso: e.id,
      resultado: "permitido",
      detalhes: {
        agente: t.valor.agente,
        tipo: "correcao",
        tarefa: t.valor.id,
      },
    });
    revalidatePath(`/admin/agentes/${t.valor.agente}`);
    return {
      ok: true,
      mensagem:
        "Correção registrada como proposta. Aprove na ficha do agente para valer nas próximas pesquisas.",
    };
  } catch (erro) {
    return { ok: false, erro: (erro as Error).message };
  }
}

const esquemaExperiencia = z.object({
  agente: z.string().min(1).max(80),
  tipo: z.enum(TIPOS_EXPERIENCIA),
  conteudo: z.string().trim().min(3).max(1000),
});

/** Procedimento, estratégia, falha, conhecimento ou exemplo (texto; nunca vira regra sozinho). */
export async function registrarExperienciaAcao(
  bruto: z.input<typeof esquemaExperiencia>,
): Promise<Resultado> {
  const acesso = await proprietario();
  if (!acesso)
    return { ok: false, erro: "Só o proprietário registra experiências." };
  const p = esquemaExperiencia.safeParse(bruto);
  if (!p.success) return { ok: false, erro: "Experiência inválida." };
  try {
    const e = await registrarExperiencia(acesso.usuario.id, {
      ...p.data,
      efeito: {},
    });
    await registrarAuditoria({
      usuarioId: acesso.usuario.id,
      contextoId: null,
      acao: "agente.experiencia.proposta",
      recurso: e.id,
      resultado: "permitido",
      detalhes: { agente: p.data.agente, tipo: p.data.tipo },
    });
    revalidatePath(`/admin/agentes/${p.data.agente}`);
    return { ok: true, mensagem: "Registrada como proposta." };
  } catch (erro) {
    return { ok: false, erro: (erro as Error).message };
  }
}

export async function decidirExperienciaAcao(
  id: string,
  decisao: "aprovada" | "rejeitada" | "arquivada",
  motivo: string,
): Promise<Resultado> {
  const acesso = await proprietario();
  if (!acesso) return { ok: false, erro: "Só o proprietário decide." };
  if (
    !z.uuid().safeParse(id).success ||
    !["aprovada", "rejeitada", "arquivada"].includes(decisao)
  )
    return { ok: false, erro: "Decisão inválida." };
  const e = await decidirExperiencia(
    acesso.usuario.id,
    id,
    decisao,
    motivo.trim().slice(0, 400) || null,
  );
  if (!e) return { ok: false, erro: "Experiência não encontrada." };
  await registrarAuditoria({
    usuarioId: acesso.usuario.id,
    contextoId: e.contextoId,
    acao: `agente.experiencia.${decisao}`,
    recurso: id,
    resultado: "permitido",
    detalhes: { agente: e.agente, tipo: e.tipo },
  });
  revalidatePath(`/admin/agentes/${e.agente}`);
  return {
    ok: true,
    mensagem:
      decisao === "aprovada"
        ? "Aprovada: vale nas próximas tarefas."
        : decisao === "rejeitada"
          ? "Rejeitada."
          : "Arquivada.",
  };
}
