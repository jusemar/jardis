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
  /** Veio de registros, tarefas ou cadastro do Jardis: não vai a provedor externo sem essa autorização. */
  interna?: boolean;
  /** Conteúdo de páginas públicas: telefone e CNPJ de empresa não são mascarados. */
  publica?: boolean;
};

export type OpcoesGeracao = {
  /** Menor = respostas mais estáveis (idioma, foco). */
  temperatura?: number;
  /** Limite de segurança do tamanho da resposta. */
  maxTokens?: number;
};

/**
 * Diagnóstico de um fluxo SEM conteúdo: só indicadores e contagens (nunca texto, raciocínio ou
 * credenciais). Permite distinguir "o provedor não mandou texto visível" de "o Jardis descartou
 * o texto" (ex.: blocos <think>) quando uma resposta termina vazia (resposta_invalida).
 */
export type DiagnosticoFluxo = {
  /** Status HTTP da resposta do provedor, quando houve resposta. */
  statusHttp?: number;
  /** ID da requisição informado pelo provedor (cabeçalho ou evento do fluxo), quando disponível. */
  idRequisicao?: string;
  /** Motivo de término informado pelo provedor (finish_reason), quando disponível. */
  motivoTermino?: string;
  /** O fluxo foi encerrado pelo marcador [DONE] do provedor. */
  recebeuDone: boolean;
  /** Eventos data: recebidos no fluxo. */
  eventos: number;
  /** Eventos fora do contrato esperado (JSON inválido ou formato inesperado). */
  eventosInvalidos: number;
  /** Pedaços com texto visível (delta.content não vazio) vindos do provedor. */
  pedacosTextoVisivel: number;
  /** Total de caracteres de texto visível vindos do provedor. */
  caracteresTextoVisivel: number;
  /** Pedaços de texto efetivamente aproveitados pelo Jardis (após remover <think>). */
  pedacosTextoAproveitado: number;
  /** Total de caracteres efetivamente aproveitados pelo Jardis. */
  caracteresTextoAproveitado: number;
  /** Pedaços de raciocínio em campo separado (delta.reasoning/reasoning_content); conteúdo nunca guardado. */
  pedacosRaciocinio: number;
  /** Total de caracteres de raciocínio em campo separado; conteúdo nunca guardado. */
  caracteresRaciocinio: number;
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
  /** Diagnóstico do fluxo (só indicadores e contagens) ao fim da leitura, com ou sem erro. */
  aoDiagnosticoFluxo?: (diagnostico: DiagnosticoFluxo) => void;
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

/** Erro devolvido pelo provedor (HTTP e corpo de erro), mascarado e curto: sem cabeçalhos nem credenciais. */
export type DetalheErroProvedor = {
  status: number;
  tipo?: string;
  codigo?: string;
  mensagem?: string;
};

export class ErroMotor extends Error {
  constructor(
    public codigo: CodigoErroMotor,
    mensagem: string,
    public detalhe?: DetalheErroProvedor,
  ) {
    super(mensagem);
  }
}

/**
 * Lê o corpo de erro de uma resposta HTTP sem sucesso ({error:{message,type,code}} da OpenAI/Gateway ou texto),
 * com segredos e identificadores pessoais mascarados e no máximo 300 caracteres. Causa (2026-12-11): o cliente
 * descartava o corpo e gravava só "indisponível", o que impediu diagnosticar a 1ª falha real do Gateway.
 */
export async function detalheDoErro(
  r: Response,
  mascarar: (t: string) => { texto: string },
): Promise<DetalheErroProvedor> {
  const bruto = (await r.text().catch(() => "")).slice(0, 4000);
  let tipo: string | undefined;
  let codigo: string | undefined;
  let mensagem = bruto;
  try {
    const j = JSON.parse(bruto) as {
      error?: { message?: unknown; type?: unknown; code?: unknown } | string;
      message?: unknown;
    };
    const e = typeof j.error === "object" && j.error ? j.error : undefined;
    mensagem = String(
      e?.message ?? (typeof j.error === "string" ? j.error : j.message) ?? "",
    );
    if (e?.type != null) tipo = String(e.type).slice(0, 80);
    if (e?.code != null) codigo = String(e.code).slice(0, 80);
  } catch {
    // corpo não-JSON: fica o texto
  }
  const limpo = mascarar(mensagem.replace(/\s+/g, " ").trim()).texto.slice(
    0,
    300,
  );
  return {
    status: r.status,
    ...(tipo && { tipo }),
    ...(codigo && { codigo }),
    ...(limpo && { mensagem: limpo }),
  };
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
