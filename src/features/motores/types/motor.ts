// Contrato que TODO motor de inteligência implementa (OpenJarvis/Ollama hoje; OpenAI e outros no futuro).
// O Jardis entrega só o que foi autorizado: mensagens do contexto ativo, sem credenciais.
// O modelo é um componente SUBSTITUÍVEL: memória, regras, agentes e permissões ficam no Jardis.

/** Provedor de IA (quem executa o modelo). */
export type ProvedorIA = "openjarvis" | "openai" | (string & {});

/** Capacidades que um motor pode oferecer ao Jardis. */
export type CapacidadeMotor =
  | "conversar"
  | "fluxo"
  | "estruturado"
  | "extrair"
  | "interpretar"
  | "planejar"
  | "ferramentas";

/** Tokens consumidos (para limites e custos por tarefa, agente e empresa). */
export type UsoTokens = {
  entrada: number;
  saida: number;
  /** Tokens de entrada servidos do cache do provedor (quando ele informa). */
  cache?: number;
};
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
  /**
   * Uso informado PELO PROVEDOR ao fim do fluxo (quando ele informa). Ausente = indisponível —
   * nunca é tratado como zero. Opcional e retrocompatível.
   */
  aoUso?: (uso: UsoTokens) => void;
};

export type RespostaConversa = {
  texto: string;
  modelo: string;
  duracaoMs: number;
  /** Quem respondeu (auditoria e custos). */
  provedor?: ProvedorIA;
  uso?: UsoTokens;
};

export type EstadoMotor = { disponivel: boolean; detalhe?: string };

export type CodigoErroMotor =
  | "indisponivel"
  | "tempo_esgotado"
  | "interrompido"
  | "resposta_invalida"
  /** Provedor externo sem autorização do proprietário (nunca vira chamada paga automática). */
  | "nao_autorizado"
  /** Limite de consumo diário/mensal atingido. */
  | "limite_atingido"
  /** Provedor configurado, mas sem credencial no servidor. */
  | "sem_credencial";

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
  provedor: ProvedorIA;
  modelo: string;
  /** Roda no computador (sem custo e sem enviar dados para fora). */
  local: boolean;
  /** Cada chamada tem custo (exige autorização e limites). */
  pago: boolean;
  /** Capacidades que este motor expõe ao Jardis. */
  capacidades: readonly CapacidadeMotor[];
  verificarSaude(): Promise<EstadoMotor>;
  conversar(pedido: PedidoConversa): Promise<RespostaConversa>;
  /** Mesma conversa, mas devolvendo o texto aos poucos (token a token). */
  conversarEmFluxo(pedido: PedidoConversa): AsyncGenerator<string>;
  /** Deixa o modelo carregado (evita a espera do carregamento a frio). */
  aquecer(): Promise<void>;
}
