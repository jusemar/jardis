import type { z } from "zod";

import type { Permissao } from "@/features/autenticacao/constants/permissoes";
import type { Dominio } from "@/features/conhecimento/constants/ecossistema";

import type { FerramentasAgente } from "../lib/ferramentas";
import type { ModeloAgente } from "../lib/modelo-agente";

// Contrato comum dos agentes do Jardis (Etapa 12.1). A definição vive no código (revisável e testável);
// a configuração operacional (estado, provedor, modelo) vive na tabela `agentes`.

export type FerramentaAgente = "busca_web" | "leitura_pagina" | "modelo_local";

/** Ações com efeito externo: NENHUMA está liberada nesta etapa; todas exigem aprovação humana específica. */
export const ACOES_EXTERNAS = [
  "contatar_fornecedor",
  "enviar_email",
  "enviar_whatsapp",
  "solicitar_cotacao",
  "comprar",
  "pagar",
  "aceitar_contrato",
  "alterar_catalogo",
  "publicar_conteudo",
] as const;
export type AcaoExterna = (typeof ACOES_EXTERNAS)[number];

export type LimitesAgente = {
  maxSegundos: number;
  maxBuscas: number;
  maxPaginas: number;
  maxChamadasModelo: number;
};

export type FonteConsultada = {
  url: string;
  titulo?: string;
  consultadaEm: string;
  situacao: "lida" | "robots" | "erro" | "bloqueada" | "suspeita" | "nao_lida";
  detalhe?: string;
};

export type ResultadoAgente = {
  /** Resumo em texto para a conversa (escrito pelo código a partir do resultado estruturado). */
  resumo: string;
  dados: unknown;
  fontes: FonteConsultada[];
  /** Tarefa seguinte (colaboração), criada pelo orquestrador quando esta conclui. */
  proxima?: { agente: string; objetivo: string; parametros: unknown };
};

export type ContextoExecucao<P> = {
  tarefaId: string;
  contexto: { id: string; slug: string; nome: string };
  parametros: P;
  ferramentas: FerramentasAgente;
  sinal: AbortSignal;
  limites: LimitesAgente;
  /** Executa uma etapa real: registra início/fim, confere cancelamento e tempo, atualiza o progresso. */
  etapa<T>(nome: string, fn: () => Promise<T>): Promise<T>;
  evento(tipo: string, descricao: string, dados?: object): Promise<void>;
  /** Conta o uso de um recurso limitado; lança erro ao ultrapassar o limite. */
  consumir(recurso: "busca" | "pagina" | "modelo"): void;
  /** Registra o modelo efetivamente usado. */
  usouModelo(modelo: string): void;
  /**
   * Modelo de linguagem do agente nesta tarefa (Qwen local por padrão; outro só pela configuração do
   * agente, com autorização e orçamento). Ausente (testes antigos) → o agente usa o modelo local.
   */
  modelo?: ModeloAgente;
  /** Lê o resultado de outra tarefa do mesmo solicitante e contexto (colaboração). */
  resultadoDaTarefa(id: string): Promise<unknown>;
  /**
   * Experiência profissional APROVADA pelo proprietário para este agente (correções, procedimentos),
   * visível ao solicitante. Nunca altera instruções, permissões ou competências: só informa o trabalho.
   */
  experiencias: ExperienciaAprovada[];
};

/** Experiência profissional de um agente (tabela `experiencias_agentes`, só as aprovadas). */
export type ExperienciaAprovada = {
  id: string;
  tipo: TipoExperiencia;
  conteudo: string;
  efeito: EfeitoExperiencia;
  aprovadaEm: string;
};
export const TIPOS_EXPERIENCIA = [
  "correcao",
  "procedimento",
  "estrategia",
  "falha",
  "conhecimento",
  "exemplo",
] as const;
export type TipoExperiencia = (typeof TIPOS_EXPERIENCIA)[number];
/**
 * Efeito estruturado (opcional) de uma correção aprovada. Hoje só o pesquisador usa: reclassificar ou
 * excluir uma empresa identificada pelo domínio ou pelo nome. Texto livre nunca vira regra sozinho.
 */
export type EfeitoExperiencia = {
  dominio?: string;
  nome?: string;
  classificacao?: string;
  excluir?: boolean;
};

/**
 * Ficha profissional (padrão de formação dos agentes, 2026-12-10). Versionada no código (revisável,
 * testável, com histórico no Git); a experiência aprovada vive no banco e é exibida junto.
 */
export type FichaProfissional = {
  versao: string;
  atualizadaEm: string;
  identidade: { nome: string; profissao: string; departamento: string };
  missao: string;
  responsabilidades: string[];
  competencias: string[];
  conhecimentos: { tema: string; conteudo: string }[];
  instrucoesPermanentes: string[];
  procedimentos: { nome: string; passos: string[] }[];
  ferramentasAutorizadas: { ferramenta: string; uso: string }[];
  contratoEntrada: { campo: string; descricao: string; obrigatorio: boolean }[];
  contratoSaida: { campo: string; descricao: string }[];
  criteriosQualidade: string[];
  permissoes: string[];
  limitesAutonomia: {
    autonomo: string[];
    comAprovacao: string[];
    nunca: string[];
  };
  colaboracao: string[];
  memoriaEspecializada: string[];
  exemplosEsperados: { pedido: string; comportamento: string }[];
  exemplosFalhas: { situacao: string; porque: string; correto: string }[];
  indicadores: { nome: string; definicao: string }[];
  historico: { versao: string; data: string; mudanca: string }[];
};

export type DefinicaoAgente<P = unknown> = {
  slug: string;
  nome: string;
  descricao: string;
  especialidade: string;
  objetivos: string[];
  /** Instruções do agente (usadas nas chamadas de modelo; conteúdo externo nunca as altera). */
  instrucoes: string;
  ferramentas: FerramentaAgente[];
  /** Domínios de atuação → empresas responsáveis (contextos permitidos). */
  dominios: Dominio[];
  /** Acesso ao conhecimento existente (sempre pelo escopo do solicitante). */
  conhecimento: "nenhum" | "ler";
  /** Permissões que o SOLICITANTE precisa ter no contexto (o agente nunca tem mais que ele). */
  permissoesExigidas: Permissao[];
  /** Ações externas que o agente poderia pedir no futuro (sempre com aprovação; nenhuma ativa). */
  acoesComAprovacao: AcaoExterna[];
  limites: LimitesAgente;
  criteriosConclusao: string[];
  /** Nomes das etapas previstas (progresso real = etapas concluídas). */
  etapas: string[];
  parametros: z.ZodType<P>;
  /**
   * Como o orquestrador reconhece um pedido para este agente na conversa: famílias de VERBOS (ação) e
   * de OBJETOS (o que se procura), normalizadas. Dados do agente, não regras por frase. Sem isto, o
   * agente só é acionado por outro agente (colaboração).
   */
  reconhecimento?: {
    verbos: string[];
    objetos: string[];
    /** Perguntas que equivalem a um pedido ("quem vende X…"), quando não se referem a registros. */
    perguntas?: string[];
  };
  /**
   * Monta a entrada a partir da mensagem; `falta` = o que perguntar ao usuário (nada é criado).
   * `entendimento`: como o agente entendeu o pedido (premissas), mostrado na resposta imediata.
   */
  prepararEntrada?(
    texto: string,
  ):
    { entrada: P; objetivo: string; entendimento?: string } | { falta: string };
  /** Ficha profissional (agentes especializados pelo padrão de formação). */
  ficha?: FichaProfissional;
  executar(ctx: ContextoExecucao<P>): Promise<ResultadoAgente>;
};
