// Contrato de saída do agente Pesquisa de Fornecedores (fichas 1.0.0 e 1.1.0). Campos novos são OPCIONAIS:
// resultados antigos (antes da formação profissional) continuam válidos para a página da tarefa, a
// Análise Comercial e a incorporação ao conhecimento.
import type { CategoriaFonte, SituacaoLocal } from "./classificacao";
import type {
  Compatibilidade,
  Interpretacao,
  TipoFornecedor,
} from "./interpretacao";

export type Informacao = {
  valor: string;
  /** verificado_na_pagina: lido na página em `fonte`; trecho_do_buscador: só no resumo do buscador. */
  condicao: "verificado_na_pagina" | "trecho_do_buscador";
  fonte: string;
  trecho: string;
};

export type FornecedorEncontrado = {
  nome: string;
  nomeOrigem: "pagina" | "titulo" | "dominio";
  site: string;
  dominio: string;
  tipoFonte:
    | "site"
    | "marketplace"
    | "perfil_social"
    | "ficha_empresa"
    | "ficha_diretorio"
    | "local_empresa"
    | "site_nao_lido";
  vendeOProduto: "sim" | "nao" | "incerto";
  menciona: boolean;
  contatos: { emails: Informacao[]; telefones: Informacao[] };
  cnpj: Informacao[];
  localizacao: Informacao[];
  precosPublicados: Informacao[];
  condicoesPublicadas: Informacao[];
  naoEncontrado: string[];
  divergencias: string[];
  conteudoSuspeito: boolean;
  // --- formação profissional (1.0.0) ---
  situacao?: "confirmado" | "provavel";
  tipo?: TipoFornecedor | "indeterminado";
  tipoOrigem?: "identidade" | "conteudo" | "modelo" | "correcao" | "nenhuma";
  tipoEvidencias?: Informacao[];
  /** Todos os contatos encontrados têm DDD de outro estado (ressalva; nada é descartado). */
  contatoAVerificar?: boolean;
  /**
   * Sinais INDEPENDENTES da atividade (ficha 1.3.0): nome, categoria do mapa, resumo do buscador, texto da
   * página. Nome e categoria são sinais, não provas: a confirmação por terceiros exige dois sinais
   * compatíveis e nenhum contrário; sinais contrários mantêm a empresa “a verificar”, com a ressalva.
   */
  sinaisTipo?: { compativeis: string[]; incompativeis: string[] };
  /** Como a confirmação foi obtida: site próprio lido ou fonte de terceiros com o tipo no próprio nome. */
  confirmacao?: "site_proprio" | "fonte_terceiros";
  compatibilidade?: Compatibilidade;
  /** Por que não está confirmado (o que falta verificar). */
  pendencias?: string[];
  cidade?: string | null;
  localSituacao?: SituacaoLocal;
  localEvidencia?: string | null;
  enderecos?: Informacao[];
  whatsapp?: Informacao[];
  /** Outras fontes da mesma empresa (duplicidades unidas). */
  outrasFontes?: string[];
  semSiteProprio?: boolean;
  /** Correção aprovada pelo proprietário aplicada a esta empresa. */
  correcao?: string;
  /** Mecanismo da pesquisa em que a empresa foi encontrada (ex.: “Google Maps”, “Google”) — ficha 1.2.0. */
  mecanismo?: string;
};

export type Descartado = {
  nome: string;
  url: string;
  tipo: TipoFornecedor | "indeterminado";
  motivo: string;
  evidencia?: string;
};

export type CoberturaLocal = {
  localizacao: string;
  consultas: string[];
  confirmados: number;
  provaveis: number;
};

export type ConsumoPesquisa = {
  consultas: number;
  limite: number;
  doCache: number;
  provedores: string[];
  paginasLidas: number;
  limitePaginas: number;
};

export type EstrategiaUsada = {
  consulta: string;
  motivo: string;
  novos: number;
  /** Mecanismo efetivamente usado (ficha 1.2.0). */
  mecanismo?: string;
};

/** Cada consulta feita, com o mecanismo EFETIVO (Google Maps, Google, DuckDuckGo; “cache”). */
export type BuscaFeita = { consulta: string; mecanismo: string };

export type ResultadoPesquisa = {
  produto: string;
  regiao: string | null;
  consultas: string[];
  ferramenta: string;
  fornecedores: FornecedorEncontrado[];
  marketplaces: {
    titulo: string;
    url: string;
    resumo: string;
    precos: string[];
  }[];
  avisos: string[];
  pesquisadoEm: string;
  // --- formação profissional (1.0.0) ---
  versaoFicha?: string;
  interpretacao?: Interpretacao;
  descartados?: Descartado[];
  cobertura?: CoberturaLocal[];
  consumo?: ConsumoPesquisa;
  encerramento?: string;
  categorias?: Partial<Record<CategoriaFonte, number>>;
  /** Reformulações e verificações feitas após a avaliação do próprio trabalho (ficha 1.1.0). */
  estrategias?: EstrategiaUsada[];
  /** Consultas com o mecanismo efetivo (ficha 1.2.0). */
  buscas?: BuscaFeita[];
};
