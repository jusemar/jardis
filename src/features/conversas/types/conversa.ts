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
};

export type ResultadoEnvio =
  | { ok: true; conversaId: string; resposta: MensagemConversa }
  | { ok: false; erro: string; conversaId?: string };

export type EstadoServicos = {
  motor: { disponivel: boolean; nome: string };
  voz: { disponivel: boolean };
  banco: { disponivel: boolean };
};
