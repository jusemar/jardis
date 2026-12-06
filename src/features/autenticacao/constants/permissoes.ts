// Catálogo de permissões do Jardis (versionado no código e revisável), no
// mesmo espírito do catálogo administrativo da Nooo. Os PAPÉIS ficam no banco.
export const PERMISSOES = [
  "painel:acessar",
  "conversas:usar",
  "conversas:historico",
  "contextos:gerenciar",
  "usuarios:gerenciar",
  "auditoria:ver",
  "motores:configurar",
  // Etapa 11: conhecimento e conversa integrada.
  "conhecimento:ler",
  "conhecimento:registrar",
  "conversas:geral",
  // Etapa 12.1: agentes e aprovações humanas.
  "tarefas:solicitar",
  "aprovacoes:decidir",
] as const;
export type Permissao = (typeof PERMISSOES)[number];

export type PapelPlataforma = "proprietario" | "usuario_autorizado";
export type PapelContexto = "administrador" | "colaborador";

/** Permissões da plataforma (valem em qualquer lugar do painel). */
export const PERMISSOES_PLATAFORMA: Record<
  PapelPlataforma,
  readonly Permissao[]
> = {
  // Controle máximo.
  proprietario: PERMISSOES,
  // Só entra no painel; o que pode fazer depende dos vínculos com contextos.
  usuario_autorizado: ["painel:acessar"],
};

/** Permissões dentro de um contexto (empresa ou pessoal) em que o usuário tem vínculo. */
export const PERMISSOES_CONTEXTO: Record<PapelContexto, readonly Permissao[]> =
  {
    administrador: [
      "conversas:usar",
      "conversas:historico",
      "usuarios:gerenciar",
      "conhecimento:ler",
      "conhecimento:registrar",
      "tarefas:solicitar",
      "aprovacoes:decidir",
    ],
    colaborador: [
      "conversas:usar",
      "conversas:historico",
      "conhecimento:ler",
      "conhecimento:registrar",
      "tarefas:solicitar",
    ],
  };
