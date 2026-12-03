import "server-only";

import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import type { Permissao } from "@/features/autenticacao/constants/permissoes";
import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import {
  type ContextoAutorizado,
  obterAcesso,
} from "@/features/autenticacao/queries/obter-acesso";

import { AcessoNegadoErro, exigirContexto } from "./exigir-contexto";

/** Identificador da conversa integrada no seletor (não é um contexto do banco). */
export const SLUG_GERAL = "geral";

/**
 * Escopo de uma conversa: um contexto específico (como na Etapa 10) ou a conversa Geral,
 * que atravessa os contextos autorizados do usuário. O RLS confere o mesmo no banco.
 */
export type EscopoConversa =
  | {
      modo: "contexto";
      usuarioId: string;
      papel: "proprietario" | "usuario_autorizado";
      contexto: ContextoAutorizado;
      /** Contextos cujo conhecimento pode ser lido/registrado (só o ativo). */
      contextos: ContextoAutorizado[];
      permissoes: Set<Permissao>;
    }
  | {
      modo: "geral";
      usuarioId: string;
      papel: "proprietario" | "usuario_autorizado";
      contexto: null;
      /** Todos os contextos com vínculo ativo em que o usuário pode usar o conhecimento. */
      contextos: ContextoAutorizado[];
      permissoes: Set<Permissao>;
    };

/** Banco: transação com o escopo da conversa (contexto nulo + modo geral na Geral). */
export function escopoBanco(e: EscopoConversa) {
  return e.modo === "geral"
    ? { usuarioId: e.usuarioId, contextoId: null, modo: "geral" as const }
    : {
        usuarioId: e.usuarioId,
        contextoId: e.contexto.id,
        modo: "contexto" as const,
      };
}

/**
 * Porta de entrada das conversas (texto, voz, histórico). "geral" exige a autorização transversal
 * explícita do perfil (`acesso_transversal`, que concede `conversas:geral`); senão, `exigirContexto`.
 */
export async function exigirEscopoConversa(
  slug: string,
  permissao: Permissao,
): Promise<EscopoConversa> {
  if (slug !== SLUG_GERAL) {
    const a = await exigirContexto(slug, permissao);
    const acesso = await obterAcesso();
    const papel = acesso.permitido ? acesso.papel : "usuario_autorizado";
    return {
      modo: "contexto",
      usuarioId: a.usuarioId,
      papel,
      contexto: a.contexto,
      contextos: [a.contexto],
      permissoes: a.permissoes,
    };
  }
  const acesso = await obterAcesso();
  if (!acesso.permitido) throw new AcessoNegadoErro(acesso.motivo);
  // A autorização transversal é a marca EXPLÍCITA do perfil (o RLS confere a mesma marca).
  const plataforma = permissoesEfetivas(acesso.papel, null);
  if (acesso.acessoTransversal) plataforma.add("conversas:geral");
  else plataforma.delete("conversas:geral");
  if (!plataforma.has("conversas:geral")) {
    await registrarAuditoria({
      usuarioId: acesso.usuario.id,
      contextoId: null,
      acao: "conversa_geral.acesso_negado",
      recurso: SLUG_GERAL,
      resultado: "negado",
      detalhes: { permissao },
    });
    throw new AcessoNegadoErro("sem_permissao");
  }
  // Só entram os contextos em que, pelo vínculo, ele poderia usar a permissão pedida.
  const contextos = acesso.contextos.filter((c) =>
    permissoesEfetivas(acesso.papel, c.papel).has(permissao),
  );
  const permissoes = new Set<Permissao>(plataforma);
  for (const c of contextos)
    for (const p of permissoesEfetivas(acesso.papel, c.papel))
      permissoes.add(p);
  if (!contextos.length) throw new AcessoNegadoErro("contexto_nao_autorizado");
  return {
    modo: "geral",
    usuarioId: acesso.usuario.id,
    papel: acesso.papel,
    contexto: null,
    contextos,
    permissoes,
  };
}
