// Catálogo do conhecimento do Jardis (versionado no código): tipos de entidade, atributos com
// tipo de valor, níveis de confirmação e organização no Obsidian. Extensível para os agentes de
// fornecedores, cotações, compras e catálogo (próxima etapa) sem reconstruir a memória.

export const TIPOS_ENTIDADE = [
  "fornecedor",
  "produto",
  "contato",
  "cotacao",
  "negociacao",
  "compra",
  "catalogo",
  "aprendizado",
  "procedimento",
  "pessoa",
  "conhecimento",
  "cliente",
  "servico",
] as const;
export type TipoEntidade = (typeof TIPOS_ENTIDADE)[number];

/** Pasta de cada tipo dentro da empresa (ou de "Pessoal") no vault do Obsidian. */
export const PASTA_DO_TIPO: Record<TipoEntidade, string> = {
  fornecedor: "Fornecedores",
  produto: "Produtos",
  contato: "Contatos",
  cotacao: "Cotações",
  negociacao: "Negociações",
  compra: "Compras",
  catalogo: "Catálogos",
  aprendizado: "Aprendizados",
  procedimento: "Processos e procedimentos",
  pessoa: "Pessoas",
  conhecimento: "Conhecimento geral",
  cliente: "Clientes",
  servico: "Serviços",
};

export const ROTULO_DO_TIPO: Record<TipoEntidade, string> = {
  fornecedor: "Fornecedor",
  produto: "Produto",
  contato: "Contato comercial",
  cotacao: "Cotação",
  negociacao: "Negociação",
  compra: "Compra",
  catalogo: "Catálogo",
  aprendizado: "Aprendizado",
  procedimento: "Procedimento",
  pessoa: "Pessoa",
  conhecimento: "Conhecimento",
  cliente: "Cliente",
  servico: "Serviço",
};

/** Palavras que indicam uma consulta POR TIPO ("quais fornecedores temos?"). Normalizadas, com radical. */
export const PALAVRAS_DO_TIPO: Partial<Record<TipoEntidade, string[]>> = {
  fornecedor: ["fornecedor", "distribuidor", "distribuidora"],
  produto: ["produto", "item", "catalogo"],
  cotacao: ["cotacao", "orcamento"],
  negociacao: ["negociacao"],
  compra: ["compra", "pedido"],
  contato: ["contato"],
  cliente: ["cliente", "clientes"],
  servico: ["servico", "servicos"],
  procedimento: ["procedimento", "procedimentos", "regra", "regras"],
};

/** Tipo de valor de um atributo (define validação, formatação e leitura de correções no Obsidian). */
export type TipoValor =
  "dinheiro" | "quantidade" | "prazo" | "texto" | "email" | "telefone";

export type DefinicaoAtributo = {
  rotulo: string;
  tipo: TipoValor;
  /** Atributo de oferta (fornecedor + produto) ou geral do fornecedor. */
  escopo: "oferta" | "geral";
  /** Após quantos dias o valor é sinalizado como possivelmente desatualizado na recuperação. */
  desatualizaEmDias?: number;
};

export const ATRIBUTOS: Record<string, DefinicaoAtributo> = {
  preco: {
    rotulo: "Preço",
    tipo: "dinheiro",
    escopo: "oferta",
    desatualizaEmDias: 60,
  },
  pedido_minimo: {
    rotulo: "Pedido mínimo",
    tipo: "quantidade",
    escopo: "oferta",
  },
  prazo_entrega: {
    rotulo: "Prazo de entrega",
    tipo: "prazo",
    escopo: "oferta",
    desatualizaEmDias: 120,
  },
  disponibilidade: {
    rotulo: "Disponibilidade",
    tipo: "texto",
    escopo: "oferta",
    desatualizaEmDias: 15,
  },
  condicao_pagamento: {
    rotulo: "Condição de pagamento",
    tipo: "texto",
    escopo: "geral",
  },
  telefone: { rotulo: "Telefone", tipo: "telefone", escopo: "geral" },
  email: { rotulo: "E-mail", tipo: "email", escopo: "geral" },
  sku: { rotulo: "SKU", tipo: "texto", escopo: "geral" },
  gtin: { rotulo: "GTIN", tipo: "texto", escopo: "geral" },
  preco_venda: {
    rotulo: "Preço de venda",
    tipo: "dinheiro",
    escopo: "geral",
    desatualizaEmDias: 60,
  },
  observacao: { rotulo: "Observação", tipo: "texto", escopo: "geral" },
  // Serviços, contratos e valores recorrentes (qualquer empresa): valor CONTRATADO/previsto, nunca
  // "pago" ou "recebido" (isso é movimento financeiro, fora do escopo da memória).
  valor: {
    rotulo: "Valor",
    tipo: "dinheiro",
    escopo: "oferta",
    desatualizaEmDias: 365,
  },
  periodicidade: { rotulo: "Periodicidade", tipo: "texto", escopo: "oferta" },
  vencimento: { rotulo: "Vencimento", tipo: "texto", escopo: "oferta" },
  natureza: { rotulo: "Natureza", tipo: "texto", escopo: "oferta" },
  // Conhecimento textual (procedimentos, regras, preferências, informações gerais): a frase do
  // proprietário, inteira, com proveniência e histórico.
  orientacao: { rotulo: "Orientação", tipo: "texto", escopo: "geral" },
  conteudo: { rotulo: "Informação", tipo: "texto", escopo: "geral" },
  categoria: { rotulo: "Categoria", tipo: "texto", escopo: "geral" },
};

/** Atributo a partir do rótulo escrito numa nota (correção ou acréscimo pelo proprietário). */
export function atributoDoRotulo(rotulo: string): string | null {
  const alvo = rotulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  for (const [chave, def] of Object.entries(ATRIBUTOS)) {
    const r = def.rotulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (r === alvo || chave === alvo.replace(/\s+/g, "_")) return chave;
  }
  return null;
}

/**
 * Grau de confirmação (proveniência). Hipóteses e opiniões NÃO viram fatos; respostas do modelo
 * nunca são fonte de conhecimento (só o texto do usuário, o Obsidian do proprietário e, no futuro,
 * agentes com evidência).
 */
export const CONFIRMACOES = [
  "fornecido_proprietario",
  "fornecido_usuario",
  "verificado",
  "terceiro",
  "nao_confirmado",
  "inferencia",
  "hipotese",
] as const;
export type Confirmacao = (typeof CONFIRMACOES)[number];

export const ROTULO_CONFIRMACAO: Record<Confirmacao, string> = {
  fornecido_proprietario: "informado pelo proprietário",
  fornecido_usuario: "informado por usuário",
  verificado: "verificado",
  terceiro: "informação de terceiro",
  nao_confirmado: "não confirmado",
  inferencia: "inferência",
  hipotese: "hipótese",
};

/** Força de cada confirmação: uma informação mais fraca nunca substitui uma mais forte sem esclarecimento. */
export const FORCA_CONFIRMACAO: Record<Confirmacao, number> = {
  fornecido_proprietario: 3,
  verificado: 3,
  fornecido_usuario: 2,
  terceiro: 1,
  inferencia: 1,
  nao_confirmado: 0,
  hipotese: 0,
};

export const ORIGENS = ["conversa", "obsidian", "agente", "sistema"] as const;
export type OrigemConhecimento = (typeof ORIGENS)[number];

/** Tipos de relação do grafo de conhecimento (relações tipadas, não só links). */
export const TIPOS_RELACAO = [
  "fornece",
  "contrata",
  "contato_de",
  "cotacao_de",
  "referente_a",
  "relacionado",
] as const;
export type TipoRelacao = (typeof TIPOS_RELACAO)[number];

export const ROTULO_RELACAO: Record<
  TipoRelacao,
  { ida: string; volta: string }
> = {
  fornece: { ida: "Fornece", volta: "Fornecido por" },
  contrata: { ida: "Contrata", volta: "Contratado por" },
  contato_de: { ida: "Contato de", volta: "Contatos" },
  cotacao_de: { ida: "Cotação de", volta: "Cotações" },
  referente_a: { ida: "Referente a", volta: "Referências" },
  relacionado: { ida: "Relacionado a", volta: "Relacionado a" },
};
