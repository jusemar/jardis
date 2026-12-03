// Quanto silêncio o Jardis espera para concluir que o usuário terminou de falar.
// Valores definidos pelo proprietário (Etapa 10, ajuste final da detecção de fala).
export const MODOS_FIM_DA_FALA = [
  "rapido",
  "normal",
  "pausado",
  "muito_pausado",
  "personalizado",
  "manual",
] as const;
export type ModoFimDaFala = (typeof MODOS_FIM_DA_FALA)[number];

export const MODO_PADRAO: ModoFimDaFala = "pausado";

export const SILENCIO_POR_MODO: Record<
  Exclude<ModoFimDaFala, "personalizado" | "manual">,
  number
> = {
  rapido: 800,
  normal: 1500,
  pausado: 2000,
  muito_pausado: 3000,
};

export const LIMITES_PERSONALIZADO = {
  minimoMs: 500,
  maximoMs: 5000,
  passoMs: 100,
  padraoMs: 2000,
} as const;

export const ROTULOS_MODO: Record<ModoFimDaFala, string> = {
  rapido: "Rápido (0,8 s)",
  normal: "Normal (1,5 s)",
  pausado: "Pausado (2 s)",
  muito_pausado: "Muito pausado (3 s)",
  personalizado: "Personalizado",
  manual: "Manual (eu aviso quando terminar)",
};
