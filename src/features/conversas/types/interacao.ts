// Estados visíveis da interação (texto e voz), inspirados nos estados do Jarvis do Matheus.
export type EstadoInteracao =
  | "disponivel"
  | "escutando"
  | "processando"
  | "respondendo"
  | "interrompido"
  | "erro";

export const ROTULOS_ESTADO: Record<EstadoInteracao, string> = {
  disponivel: "Disponível",
  escutando: "Escutando",
  processando: "Processando",
  respondendo: "Respondendo",
  interrompido: "Interrompido",
  erro: "Erro",
};
