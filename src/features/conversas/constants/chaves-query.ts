// Chaves do TanStack Query centralizadas (padrão da Nooo).
export const chavesConversas = {
  todas: ["conversas"] as const,
  lista: (contexto: string) => ["conversas", contexto, "lista"] as const,
  mensagens: (contexto: string, conversaId: string | null) =>
    ["conversas", contexto, "mensagens", conversaId] as const,
  servicos: ["conversas", "servicos"] as const,
};
