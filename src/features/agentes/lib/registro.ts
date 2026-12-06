import "server-only";

import { agenteAnaliseComercial } from "../definicoes/analise-comercial";
import { agentePesquisaFornecedores } from "../definicoes/pesquisa-fornecedores";
import type { DefinicaoAgente } from "../types/agente";

// Catálogo de agentes REAIS do Jardis (nenhum agente de demonstração). Novos agentes entram aqui com o
// mesmo contrato; a tabela `agentes` guarda estado, provedor e modelo configuráveis.
export const AGENTES: readonly DefinicaoAgente<never>[] = [
  agentePesquisaFornecedores as unknown as DefinicaoAgente<never>,
  agenteAnaliseComercial as unknown as DefinicaoAgente<never>,
];

export function definicaoDoAgente(
  slug: string,
): DefinicaoAgente<unknown> | null {
  return (
    (AGENTES.find((a) => a.slug === slug) as
      DefinicaoAgente<unknown> | undefined) ?? null
  );
}
