import "server-only";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { cache } from "react";

import { comEscopo } from "@/db/connection";
import { contextos, perfisPlataforma, vinculosContexto } from "@/db/schema";

import type { PapelContexto, PapelPlataforma } from "../constants/permissoes";
import { obterAuth } from "../lib/auth";

export type ContextoAutorizado = {
  id: string;
  slug: string;
  nome: string;
  tipo: "pessoal" | "empresa";
  ficticio: boolean;
  papel: PapelContexto;
};

export type Acesso =
  | { permitido: false; motivo: "sessao_ausente" | "sem_permissao" }
  | {
      permitido: true;
      usuario: { id: string; nome: string; email: string };
      papel: PapelPlataforma;
      /** Autorização transversal explícita (conversa Geral). */
      acessoTransversal: boolean;
      contextos: ContextoAutorizado[];
    };

/**
 * Valida a sessão do Better Auth NO SERVIDOR e carrega o perfil e os vínculos.
 * Sem sessão válida ou sem perfil ativo → acesso negado. Memorizado por requisição.
 */
export const obterAcesso = cache(async (): Promise<Acesso> => {
  const sessao = await obterAuth().api.getSession({ headers: await headers() });
  if (!sessao?.user) return { permitido: false, motivo: "sessao_ausente" };

  const usuarioId = sessao.user.id;
  const dados = await comEscopo({ usuarioId, contextoId: null }, async (tx) => {
    const [perfil] = await tx
      .select()
      .from(perfisPlataforma)
      .where(
        and(
          eq(perfisPlataforma.usuarioId, usuarioId),
          eq(perfisPlataforma.ativo, true),
        ),
      );
    if (!perfil) return null;
    const vinculos = await tx
      .select({
        id: contextos.id,
        slug: contextos.slug,
        nome: contextos.nome,
        tipo: contextos.tipo,
        ficticio: contextos.ficticio,
        papel: vinculosContexto.papel,
      })
      .from(vinculosContexto)
      .innerJoin(contextos, eq(contextos.id, vinculosContexto.contextoId))
      .where(
        and(
          eq(vinculosContexto.usuarioId, usuarioId),
          eq(vinculosContexto.ativo, true),
        ),
      )
      .orderBy(contextos.tipo, contextos.nome);
    return { perfil, vinculos };
  });

  if (!dados) return { permitido: false, motivo: "sem_permissao" };
  return {
    permitido: true,
    usuario: {
      id: usuarioId,
      nome: sessao.user.name,
      email: sessao.user.email,
    },
    papel: dados.perfil.papel,
    acessoTransversal: dados.perfil.acessoTransversal,
    contextos: dados.vinculos,
  };
});
