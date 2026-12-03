// Contrato que TODO motor de inteligência implementa (OpenJarvis hoje; outros no futuro).
// O Jardis entrega só o que foi autorizado: mensagens do contexto ativo, sem credenciais.
export type MensagemMotor = {
  papel: "sistema" | "usuario" | "assistente";
  conteudo: string;
};

export type OpcoesGeracao = {
  /** Menor = respostas mais estáveis (idioma, foco). */
  temperatura?: number;
  /** Limite de segurança do tamanho da resposta. */
  maxTokens?: number;
};

export type PedidoConversa = {
  mensagens: MensagemMotor[];
  /** Cancela a espera (interrupção pelo usuário ou tempo-limite). */
  sinal: AbortSignal;
  opcoes?: OpcoesGeracao;
};

export type RespostaConversa = {
  texto: string;
  modelo: string;
  duracaoMs: number;
};

export type EstadoMotor = { disponivel: boolean; detalhe?: string };

export type CodigoErroMotor =
  "indisponivel" | "tempo_esgotado" | "interrompido" | "resposta_invalida";

export class ErroMotor extends Error {
  constructor(
    public codigo: CodigoErroMotor,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

export interface MotorInteligencia {
  id: string;
  nome: string;
  /** Capacidades que este motor expõe ao Jardis nesta etapa. */
  capacidades: readonly "conversar"[];
  verificarSaude(): Promise<EstadoMotor>;
  conversar(pedido: PedidoConversa): Promise<RespostaConversa>;
  /** Mesma conversa, mas devolvendo o texto aos poucos (token a token). */
  conversarEmFluxo(pedido: PedidoConversa): AsyncGenerator<string>;
  /** Deixa o modelo carregado (evita a espera do carregamento a frio). */
  aquecer(): Promise<void>;
}
