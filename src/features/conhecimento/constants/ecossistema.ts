// Ecossistema do proprietário: como reconhecer cada contexto numa mensagem e quais domínios
// (responsabilidades) pertencem a quem. Regras DETERMINÍSTICAS usadas pela conversa Geral para
// identificar empresas envolvidas e o contexto correto de um aprendizado, sem depender do modelo.

export type Dominio =
  | "compras"
  | "fornecedores"
  | "produtos"
  | "catalogo"
  | "vendas"
  | "marketing"
  | "tecnologia"
  | "contabilidade"
  | "consultoria"
  | "atendimento"
  | "pessoal";

export type PerfilContexto = {
  /** Como o contexto é chamado nas mensagens (normalizado, sem acento). */
  apelidos: string[];
  /** Responsabilidades do contexto no ecossistema. */
  dominios: Dominio[];
  descricao: string;
  /** Relações do ecossistema (diretriz do proprietário), desenhadas no grafo integrado. */
  servicos?: Array<{ descricao: string; destinos: string[] }>;
};

export const ECOSSISTEMA: Record<string, PerfilContexto> = {
  nooo: {
    apelidos: ["nooo", "noo"],
    dominios: ["compras", "fornecedores", "produtos", "catalogo", "vendas"],
    descricao:
      "e-commerce: fornecedores, produtos, cotações, compras, catálogo e vendas",
  },
  netviu: {
    apelidos: ["netviu", "net viu"],
    dominios: ["marketing", "tecnologia"],
    descricao:
      "tecnologia, desenvolvimento e marketing; presta serviços à Nooo, à Vincis e a si mesma",
    servicos: [
      {
        descricao: "Presta marketing, desenvolvimento e tecnologia para",
        destinos: ["nooo", "vincis", "netviu"],
      },
    ],
  },
  vincis: {
    apelidos: ["vincis"],
    dominios: ["contabilidade", "consultoria"],
    descricao: "contabilidade e consultoria empresarial",
  },
  jaaa: {
    apelidos: ["jaaa", "jaa"],
    dominios: ["atendimento"],
    descricao:
      "conecta clientes e atendimentos originados nos sites do ecossistema",
    servicos: [
      {
        descricao: "Conecta clientes e atendimentos de",
        destinos: ["nooo", "netviu", "vincis"],
      },
    ],
  },
  pessoal: {
    apelidos: [
      "pessoal",
      "minha vida pessoal",
      "contexto pessoal",
      "meu pessoal",
    ],
    dominios: ["pessoal"],
    descricao: "ambiente pessoal do proprietário",
  },
};

/** Palavras (normalizadas, com radical) que indicam cada domínio numa solicitação. */
export const SINAIS_DOMINIO: Record<Dominio, string[]> = {
  compras: [
    "compra",
    "comprar",
    "cotacao",
    "cotar",
    "orcamento",
    "negociar",
    "negociacao",
    "pedido",
    "preco",
    "entrega",
    "frete",
  ],
  fornecedores: [
    "fornecedor",
    "fornece",
    "distribuidora",
    "distribuidor",
    "atacado",
  ],
  produtos: [
    "produto",
    "kit",
    "peca",
    "estoque",
    "disponibilidade",
    "sku",
    "gtin",
  ],
  catalogo: ["catalogo", "anuncio", "vitrine", "loja"],
  vendas: ["venda", "vender", "cliente"],
  marketing: [
    "campanha",
    "marketing",
    "divulgacao",
    "divulgar",
    "anuncio",
    "rede",
    "social",
    "conteudo",
    "post",
    "publicidade",
  ],
  tecnologia: [
    "site",
    "sistema",
    "desenvolvimento",
    "software",
    "aplicativo",
    "app",
  ],
  contabilidade: [
    "contabil",
    "contabilidade",
    "imposto",
    "fiscal",
    "balanco",
    "nota",
  ],
  consultoria: ["consultoria"],
  atendimento: ["atendimento", "lead", "chamado", "suporte"],
  pessoal: ["pessoal", "familia", "saude", "lazer", "viagem"],
};

/** Domínios dos tipos de entidade comercial (para inferir o contexto de um aprendizado). */
export const DOMINIO_DO_TIPO: Record<string, Dominio> = {
  fornecedor: "fornecedores",
  produto: "produtos",
  cotacao: "compras",
  negociacao: "compras",
  compra: "compras",
  catalogo: "catalogo",
  contato: "fornecedores",
};
