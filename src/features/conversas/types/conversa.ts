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
  /** Conhecimento usado/registrado na resposta (Etapa 11), para transparência na interface. */
  conhecimento?: {
    usado: Array<{ nome: string; contexto: string }>;
    registrados: number;
    conflitos: number;
    contextosEnvolvidos: string[];
  };
};

export type EstadoServicos = {
  motor: { disponivel: boolean; nome: string };
  voz: { disponivel: boolean };
  banco: { disponivel: boolean };
};
