// Tipos do conhecimento do Jardis (contratos entre extrator, validação, registro, recuperação e agentes).
import type { ValorFato } from "@/db/tables/conhecimento";

import type {
  Confirmacao,
  OrigemConhecimento,
  TipoEntidade,
} from "../constants/tipos";

/** O que o extrator (modelo) PROPÕE a partir de uma mensagem. Nada disso é confiável até a validação. */
export type PropostaRegistro = {
  fornecedor: string | null;
  produto: string | null;
  preco_reais: number | null;
  preco_anterior_reais: number | null;
  pedido_minimo_unidades: number | null;
  prazo_entrega_dias: number | null;
  prazo_dias_uteis: boolean | null;
  condicao_pagamento: string | null;
  disponibilidade: string | null;
  telefone: string | null;
  email: string | null;
};

/** Contrato de qualquer extrator estruturado (modelo local hoje; outro motor no futuro). */
export interface ExtratorConhecimento {
  id: string;
  extrair(texto: string, sinal: AbortSignal): Promise<PropostaRegistro[]>;
}

/** Fato validado e ancorado no texto, pronto para resolução de entidade e registro. */
export type FatoProposto = {
  entidade: { tipo: TipoEntidade; nome: string };
  objeto?: { tipo: TipoEntidade; nome: string };
  atributo: string;
  valor: ValorFato;
  /** Valor anterior que o usuário declarou ("de R$ 85 para R$ 92"): conferido com o registrado. */
  anteriorDeclarado?: ValorFato;
};

export type Rejeicao = { campo: string; motivo: string };

/** Quem está registrando, de onde e com que grau de confirmação. */
export type Proveniencia = {
  origem: OrigemConhecimento;
  confirmacao: Confirmacao;
  usuarioId: string;
  conversaId?: string | null;
  evidencia: string;
  /** O contexto foi inferido por regra de domínio (não citado nem encontrado). */
  contextoInferido?: boolean;
  /** Correção explícita do proprietário (Obsidian): prioridade sobre fontes mais fracas. */
  revisadoProprietario?: boolean;
};

export type ResultadoFato = {
  acao: "criado" | "atualizado" | "inalterado" | "conflito";
  contexto: string;
  entidade: string;
  objeto?: string;
  atributo: string;
  novo: string;
  anterior?: string;
  motivo?: string;
};

/** Pedido de esclarecimento (ambiguidade relevante): nada é registrado até a resposta. */
export type Esclarecimento = { pergunta: string };

export type ResultadoAprendizado = {
  avaliado: boolean;
  fatos: ResultadoFato[];
  entidadesNovas: string[];
  esclarecimentos: Esclarecimento[];
  rejeitados: Rejeicao[];
  /** Ids das entidades tocadas (para a projeção e para a recuperação no mesmo turno). */
  entidadeIds: string[];
  /** Grau de confirmação aplicado aos fatos desta mensagem. */
  confirmacao?: Confirmacao;
  motivoNaoAvaliado?:
    | "sem_sinais"
    | "pergunta"
    | "planejamento"
    | "execucao"
    | "autorizacao"
    | "hipotese"
    | "credencial"
    | "sem_permissao"
    | "erro_extrator";
};
