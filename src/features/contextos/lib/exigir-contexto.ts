import "server-only";

import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import type { Permissao } from "@/features/autenticacao/constants/permissoes";
import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import {
  type ContextoAutorizado,
  obterAcesso,
} from "@/features/autenticacao/queries/obter-acesso";

export class AcessoNegadoErro extends Error {
  constructor(
    public motivo:
      "sessao_ausente" | "sem_permissao" | "contexto_nao_autorizado",
  ) {
    super("Acesso negado.");
  }
}

export type AcessoContexto = {
  usuarioId: string;
  contexto: ContextoAutorizado;
  permissoes: Set<Permissao>;
};

/**
 * Porta de entrada de TODA operação por contexto (server actions e rotas):
 * sessão válida + vínculo ativo com o contexto + permissão exigida.
 * O contexto vem do cliente só como "pedido"; quem decide é o servidor.
 */
export async function exigirContexto(
  slug: string,
  permissao: Permissao,
): Promise<AcessoContexto> {
  const acesso = await obterAcesso();
  if (!acesso.permitido) throw new AcessoNegadoErro(acesso.motivo);

  const contexto = acesso.contextos.find((c) => c.slug === slug);
  const permissoes = permissoesEfetivas(acesso.papel, contexto?.papel ?? null);
  if (!contexto || !permissoes.has(permissao)) {
    await registrarAuditoria({
      usuarioId: acesso.usuario.id,
      contextoId: contexto?.id ?? null,
      acao: "contexto.acesso_negado",
      recurso: slug.slice(0, 60),
      resultado: "negado",
      detalhes: { permissao },
    });
    throw new AcessoNegadoErro("contexto_nao_autorizado");
  }
  return { usuarioId: acesso.usuario.id, contexto, permissoes };
}
