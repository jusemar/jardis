// Regras puras de autorização (sem React e sem banco): fáceis de testar.
import {
  type PapelContexto,
  type PapelPlataforma,
  type Permissao,
  PERMISSOES_CONTEXTO,
  PERMISSOES_PLATAFORMA,
} from "../constants/permissoes";

/**
 * Permissões efetivas de um usuário num contexto.
 * Sem vínculo ativo com o contexto → nenhuma permissão de contexto,
 * nem para o proprietário (o vínculo é o que liga a pessoa aos dados).
 */
export function permissoesEfetivas(
  papel: PapelPlataforma,
  papelNoContexto: PapelContexto | null,
): Set<Permissao> {
  const efetivas = new Set<Permissao>(PERMISSOES_PLATAFORMA[papel]);
  if (papelNoContexto) {
    for (const p of PERMISSOES_CONTEXTO[papelNoContexto]) efetivas.add(p);
  } else {
    efetivas.delete("conversas:usar");
    efetivas.delete("conversas:historico");
    efetivas.delete("conhecimento:ler");
    efetivas.delete("conhecimento:registrar");
    efetivas.delete("tarefas:solicitar");
    efetivas.delete("aprovacoes:decidir");
  }
  return efetivas;
}

/** Capacidades que um AGENTE pode pedir. */
export const CAPACIDADES_AGENTE = [
  "conversar",
  "consultar_conhecimento",
  "propor_conhecimento",
] as const;
export type CapacidadeAgente = (typeof CAPACIDADES_AGENTE)[number];

const PERMISSAO_EXIGIDA: Record<CapacidadeAgente, Permissao> = {
  conversar: "conversas:usar",
  consultar_conhecimento: "conhecimento:ler",
  propor_conhecimento: "conhecimento:registrar",
};

/**
 * O agente nunca recebe mais do que o usuário responsável tem:
 * capacidades = pedidas pelo agente ∩ permitidas ao usuário.
 */
export function capacidadesDoAgente(
  pedidas: readonly CapacidadeAgente[],
  permissoesUsuario: Set<Permissao>,
): CapacidadeAgente[] {
  return pedidas.filter((c) => permissoesUsuario.has(PERMISSAO_EXIGIDA[c]));
}
