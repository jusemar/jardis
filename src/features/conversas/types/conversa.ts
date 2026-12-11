export type ResumoConversa = {
  id: string;
  titulo: string;
  atualizadoEm: string;
};

export type MensagemConversa = {
  id: string;
  papel: "usuario" | "assistente";
  conteudo: string;
  origem: "texto" | "voz";
  estado: "concluida" | "erro" | "interrompida";
  criadoEm: string;
  duracaoMs?: number;
  /** Modelo que gerou a resposta (ausente quando a resposta veio só do código). Opcional. */
  modelo?: string;
  /** Provedor que gerou a resposta (ollama, openai…). Opcional. */
  provedor?: string;
  /** O modelo configurado NÃO respondeu: qual era o solicitado e por quê (bloqueio pela política/orçamento). */
  substituicao?: { solicitado: string; motivo: string };
  /** Conhecimento usado/registrado na resposta (Etapa 11), para transparência na interface. */
  conhecimento?: {
    usado: Array<{ nome: string; contexto: string }>;
    registrados: number;
    conflitos: number;
    contextosEnvolvidos: string[];
  };
  /** Tarefa de agente ligada à mensagem (Etapa 12.1): distingue resposta de atividade em andamento. */
  tarefa?: { id: string; agente: string; estado: string; continua?: boolean };
};

export type EstadoServicos = {
  motor: { disponivel: boolean; nome: string };
  voz: { disponivel: boolean };
  banco: { disponivel: boolean };
};
