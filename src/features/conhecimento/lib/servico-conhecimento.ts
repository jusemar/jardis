import "server-only";

// Contrato de acesso ao conhecimento para AGENTES (fundação para fornecedores, cotações, compras e
// marketing). A memória pertence ao Jardis e ao contexto autorizado — não a um agente ou modelo:
// todos consultam e propõem pela mesma fonte oficial (PostgreSQL), sem silos nem cópias.
// Regras: o agente nunca recebe mais que o usuário responsável (capacidadesDoAgente = interseção);
// ele lê o próprio contexto de atuação e, nas empresas atendidas, SÓ os tipos dos escopos delegados.
import { and, eq, gt, isNull, or } from "drizzle-orm";

import { comEscopo, type TransacaoJardis } from "@/db/connection";
import { delegacoes } from "@/db/schema";
import type { Permissao } from "@/features/autenticacao/constants/permissoes";
import {
  type CapacidadeAgente,
  capacidadesDoAgente,
} from "@/features/autenticacao/lib/permissoes";

import { type TipoEntidade, TIPOS_ENTIDADE } from "../constants/tipos";
import type {
  FatoProposto,
  Proveniencia,
  ResultadoAprendizado,
} from "../types/conhecimento";
import { aplicarFatosPropostos } from "./aprendizado";
import { recuperarConhecimento, type ResultadoRecuperacao } from "./recuperar";

/** Tipos de entidade liberados por escopo de delegação (nunca "tudo"). */
export const TIPOS_POR_ESCOPO: Record<string, TipoEntidade[]> = {
  "catalogo:ler": ["produto", "catalogo"],
  "compras:ler": [
    "fornecedor",
    "contato",
    "produto",
    "cotacao",
    "negociacao",
    "compra",
  ],
  "marketing:campanhas": ["conhecimento", "aprendizado"],
  "marketing:marca": ["conhecimento"],
};

export type Ctx = { id: string; slug: string; nome: string };

export type AgenteConhecimento = {
  id: string;
  /** Contexto em nome do qual o agente atua (ex.: Netviu para o agente de marketing). */
  atuaPor: Ctx;
  capacidades: readonly CapacidadeAgente[];
};

/** Quem é o responsável humano e o que ele pode (vem de exigirEscopoConversa no servidor). */
export type ResponsavelHumano = {
  usuarioId: string;
  permissoes: Set<Permissao>;
  contextos: Ctx[];
  /** O banco precisa confirmar a autorização transversal para ler vários contextos. */
  transversal: boolean;
};

export class AgenteSemPermissaoErro extends Error {}

/** Contextos e tipos que o agente pode LER, já limitados pelo usuário responsável e pelas delegações. */
export async function escopoDeLeituraDoAgente(
  tx: TransacaoJardis,
  agente: AgenteConhecimento,
  humano: ResponsavelHumano,
) {
  if (
    !capacidadesDoAgente(agente.capacidades, humano.permissoes).includes(
      "consultar_conhecimento",
    )
  )
    throw new AgenteSemPermissaoErro(
      "O agente não pode consultar conhecimento com as permissões do usuário.",
    );
  if (!humano.contextos.some((c) => c.id === agente.atuaPor.id))
    throw new AgenteSemPermissaoErro(
      "O usuário não tem acesso ao contexto de atuação do agente.",
    );

  const contextos: Ctx[] = [agente.atuaPor];
  const tiposPermitidos = new Map<string, Set<TipoEntidade>>([
    [agente.atuaPor.id, new Set(TIPOS_ENTIDADE)],
  ]);
  if (!humano.transversal) return { contextos, tiposPermitidos };

  const ativas = await tx
    .select()
    .from(delegacoes)
    .where(
      and(
        eq(delegacoes.prestadorContextoId, agente.atuaPor.id),
        eq(delegacoes.ativa, true),
        or(isNull(delegacoes.validaAte), gt(delegacoes.validaAte, new Date())),
      ),
    );
  for (const d of ativas) {
    const cliente = humano.contextos.find((c) => c.id === d.clienteContextoId);
    if (!cliente || cliente.id === agente.atuaPor.id) continue;
    const tipos = new Set(d.escopos.flatMap((e) => TIPOS_POR_ESCOPO[e] ?? []));
    if (!tipos.size) continue;
    contextos.push(cliente);
    tiposPermitidos.set(cliente.id, tipos);
  }
  return { contextos, tiposPermitidos };
}

/** Consulta de conhecimento por um agente (mesma recuperação da conversa, com o escopo do agente). */
export async function consultarComoAgente(
  agente: AgenteConhecimento,
  humano: ResponsavelHumano,
  consulta: string,
): Promise<ResultadoRecuperacao> {
  const escopoBanco = humano.transversal
    ? { usuarioId: humano.usuarioId, contextoId: null, modo: "geral" as const }
    : {
        usuarioId: humano.usuarioId,
        contextoId: agente.atuaPor.id,
        modo: "contexto" as const,
      };
  return comEscopo(escopoBanco, async (tx) => {
    const { contextos, tiposPermitidos } = await escopoDeLeituraDoAgente(
      tx,
      agente,
      humano,
    );
    return recuperarConhecimento(tx, consulta, { contextos, tiposPermitidos });
  });
}

/**
 * Um agente PROPÕE fatos (já validados contra a evidência) no SEU contexto de atuação. Registro com
 * origem "agente" e a confirmação informada (ex.: "terceiro" para resposta de fornecedor): uma fonte
 * mais fraca nunca substitui a do proprietário sem esclarecimento (vira conflito).
 */
export async function proporComoAgente(
  agente: AgenteConhecimento,
  humano: ResponsavelHumano,
  fatos: FatoProposto[],
  prov: Omit<Proveniencia, "origem" | "usuarioId">,
): Promise<ResultadoAprendizado> {
  if (
    !capacidadesDoAgente(agente.capacidades, humano.permissoes).includes(
      "propor_conhecimento",
    )
  )
    throw new AgenteSemPermissaoErro(
      "O agente não pode registrar conhecimento com as permissões do usuário.",
    );
  if (!humano.contextos.some((c) => c.id === agente.atuaPor.id))
    throw new AgenteSemPermissaoErro(
      "O usuário não tem acesso ao contexto de atuação do agente.",
    );
  const resultado: ResultadoAprendizado = {
    avaliado: true,
    fatos: [],
    entidadesNovas: [],
    esclarecimentos: [],
    rejeitados: [],
    entidadeIds: [],
    confirmacao: prov.confirmacao,
  };
  await comEscopo(
    {
      usuarioId: humano.usuarioId,
      contextoId: agente.atuaPor.id,
      modo: "contexto",
    },
    (tx) =>
      aplicarFatosPropostos(tx, {
        escopo: { modo: "contexto" },
        contextosRegistro: [agente.atuaPor],
        texto: prov.evidencia,
        fatos,
        prov: { ...prov, origem: "agente", usuarioId: humano.usuarioId },
        resultado,
      }),
  );
  return resultado;
}
