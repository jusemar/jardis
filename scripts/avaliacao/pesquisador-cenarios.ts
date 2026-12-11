// Avaliação PROFISSIONAL do agente 01 — Pesquisa de Fornecedores (fichas 1.0.0 e 1.1.0, 2026-12-10).
// Cenários com DADOS FICTÍCIOS e FONTES SIMULADAS (domínios .test, reservados e inexistentes; nomes com
// "Fictícia"). Nenhuma consulta real, nenhum crédito da SerpApi. Usado pelo teste de integração (sem
// modelo) e por `avaliar-pesquisador.ts` (com o Qwen 3.5 2B local, gratuito).
import {
  agentePesquisaFornecedores,
  type EntradaPesquisa,
  type ResultadoPesquisa,
} from "@/features/agentes/definicoes/pesquisa-fornecedores";
import type {
  FerramentasAgente,
  ResultadoBusca,
} from "@/features/agentes/lib/ferramentas";
import type {
  ContextoExecucao,
  ExperienciaAprovada,
  LimitesAgente,
  ResultadoAgente,
} from "@/features/agentes/types/agente";
import { normalizar } from "@/features/conhecimento/lib/texto";

export type Cenario = {
  id: string;
  segmento: string;
  casos: string[];
  pedido: string;
  /** Resultados por consulta: a primeira regra cujo trecho aparece na consulta vence. */
  buscas: {
    quando: string;
    resultados: ResultadoBusca[];
    exata?: boolean;
    /** Simula falha da central (ex.: "franquia_esgotada") a partir da N-ésima consulta (1 = primeira). */
    falhaApartirDe?: { n: number; detalhe: string };
    /**
     * Regra do Google Maps (só casa com pesquisas no mapa). Cenário SEM regras de mapa simula o mapa
     * indisponível: a central faz a pesquisa normal com a mesma frase (como sem SerpApi).
     */
    mecanismo?: "google_maps";
  }[];
  paginas: Record<string, string>;
  /** Palavras-chave (normalizadas) das empresas que DEVEM ser entregues (confirmadas ou a verificar). */
  compativeis: string[];
  /** Das compatíveis, as que devem sair confirmadas. */
  confirmadas?: string[];
  /** Palavras-chave das empresas que NÃO podem ser entregues como fornecedores. */
  incompativeis: string[];
  limites?: Partial<LimitesAgente>;
  experiencias?: ExperienciaAprovada[];
  /** Verificações profissionais específicas do cenário (devolvem as falhas encontradas). */
  verificar?: (
    r: ResultadoAgente & {
      dados: ResultadoPesquisa;
      eventos?: { tipo: string; descricao: string }[];
    },
  ) => string[];
};

/** Resultado do bloco LOCAL do buscador (fictício), como a central entrega. */
const local = (
  nome: string,
  categoria: string,
  endereco: string,
  telefone: string | null,
  site: string | null = null,
): ResultadoBusca => ({
  titulo: nome,
  url: site ?? `https://www.google.com/maps/search/${encodeURIComponent(nome)}`,
  resumo: [categoria, endereco, telefone].filter(Boolean).join(" · "),
  local: { nome, categoria, endereco, telefone, site },
});

const r = (titulo: string, url: string, resumo = ""): ResultadoBusca => ({
  titulo,
  url,
  resumo,
});

export const CENARIOS: Cenario[] = [
  {
    id: "motopecas-bh-contagem",
    segmento: "Motopeças",
    casos: [
      "solicitação natural (abreviação BH, empresa no fim)",
      "distribuidor confundido com varejista",
      "prestador de serviços confundido com fornecedor",
      "cidade incorreta",
      "empresas duplicadas (site + ficha de mapa)",
      "ausência de site próprio (perfil em rede social)",
      "WhatsApp não presumido a partir do telefone",
      "pesquisa sem solicitação de análise comercial",
    ],
    pedido:
      "Jardis, pesquise distribuidores de motopeças em BH e Contagem para a empresa Nooo.",
    buscas: [
      {
        quando: "Belo Horizonte",
        resultados: [
          r(
            "Promoção de motos 🔥 | Instagram",
            "https://www.instagram.com/p/FICTICIO1/",
          ),
          r(
            "Atacado de Motopeças para Lojistas | Distribuidora Fictícia Alfa",
            "https://alfa-distribuidora.test/",
            "Distribuidora de motopeças em Belo Horizonte. Venda exclusiva para lojistas.",
          ),
          r(
            "Oficina Fictícia Moto Beta - Revisão e peças",
            "https://oficina-beta.test/",
            "Oficina de motos em Belo Horizonte, peças e acessórios.",
          ),
          r(
            "Loja Fictícia Gama Motos — motopeças online",
            "https://gama-motos.test/",
            "Compre motopeças online com frete grátis.",
          ),
          r(
            "Empresas de comércio por atacado de peças para motocicletas em MG",
            "https://www.econodata.com.br/empresas/mg/ficticio",
          ),
        ],
      },
      {
        quando: "Contagem",
        resultados: [
          r(
            "Delta Distribuidora Fictícia | Motopeças no atacado",
            "https://delta-motopecas.test/",
            "Distribuidora de motopeças em Contagem.",
          ),
          r(
            "Delta Distribuidora Fictícia de Motopeças - Contagem",
            "https://www.waze.com/live-map/directions/delta-distribuidora-ficticia-de-motopecas-contagem",
          ),
          r(
            "Épsilon Motopeças Fictícia (@epsilonmotopecasficticia) • Instagram",
            "https://www.instagram.com/epsilonmotopecasficticia/",
            "Distribuidora de motopeças em Contagem. Atacado para lojistas.",
          ),
          r(
            "Zeta Distribuidora Fictícia de Motopeças",
            "https://zeta-distribuidora.test/",
            "Distribuidora de motopeças.",
          ),
        ],
      },
    ],
    paginas: {
      "https://alfa-distribuidora.test/":
        "Distribuidora Fictícia Alfa — distribuidora de motopeças. Venda exclusiva para lojistas, cadastro de lojista com CNPJ. Pedido mínimo de R$ 500. Rua das Flores Fictícia, 100 - Centro, Belo Horizonte - MG. Telefone (31) 3333-1000. WhatsApp: (31) 99999-1000. vendas@alfa-distribuidora.test",
      "https://oficina-beta.test/":
        "Oficina Fictícia Moto Beta: oficina mecânica especializada. Revisão, troca de óleo, conserto e manutenção de motos. Agende seu horário. Também vendemos peças e acessórios, motopeças originais. Belo Horizonte - MG. (31) 3333-3000",
      "https://gama-motos.test/":
        "Loja Fictícia Gama Motos — loja virtual de motopeças. Adicionar ao carrinho. Compre agora com frete grátis para todo o Brasil, parcele em 10x. Atendimento ao consumidor final. Belo Horizonte - MG. (31) 3333-4000",
      "https://delta-motopecas.test/":
        "Delta Distribuidora Fictícia — distribuidora de motopeças para revendedores. Atendemos lojistas de todo o estado. Avenida Fictícia Industrial, 2000 - Contagem - MG. Fone (31) 3333-2000.",
      "https://zeta-distribuidora.test/":
        "Zeta Distribuidora Fictícia — distribuidora de motopeças. Rua Fictícia XV, 50 - Curitiba - PR. (41) 3333-5000",
    },
    compativeis: ["alfa", "delta", "epsilon"],
    confirmadas: ["alfa", "delta"],
    incompativeis: ["oficina", "gama", "zeta"],
    verificar: (x) => {
      const f: string[] = [];
      const d = x.dados;
      const delta = d.fornecedores.find((v) =>
        normalizar(v.nome).includes("delta"),
      );
      if (delta?.whatsapp?.length)
        f.push("Delta não publica WhatsApp, mas saiu com WhatsApp.");
      if (
        d.fornecedores.filter((v) => normalizar(v.nome).includes("delta"))
          .length > 1
      )
        f.push("Delta duplicada (site + Waze).");
      const alfa = d.fornecedores.find((v) =>
        normalizar(v.nome).includes("alfa"),
      );
      if (alfa && alfa.whatsapp?.[0]?.valor !== "(31) 99999-1000")
        f.push("WhatsApp da Alfa não identificado.");
      const eps = d.fornecedores.find((v) =>
        normalizar(v.nome).includes("epsilon"),
      );
      if (eps && !eps.semSiteProprio)
        f.push("Épsilon deveria aparecer sem site próprio.");
      if (x.proxima) f.push("Análise Comercial acionada sem pedido.");
      if (
        !/\| Fornecedor \| Tipo \| Cidade \| Telefone \| WhatsApp \| Site \|/.test(
          x.resumo,
        )
      )
        f.push("A entrega não traz a tabela de fornecedores.");
      if (d.consultas.some((c) => /nooo|empresa/i.test(c)))
        f.push("Nome da empresa vazou para as consultas.");
      // 1.3.0: com candidato compatível a verificar, usa o orçamento restante (nunca além de 4).
      if (d.consultas.length < 2 || d.consultas.length > 4)
        f.push(
          `Esperava de 2 a 4 consultas (uma por cidade + verificação), houve ${d.consultas.length}.`,
        );
      return f;
    },
  },
  {
    id: "embalagens",
    segmento: "Embalagens",
    casos: [
      "solicitação natural sem tipo nem cidade (premissas)",
      "prestador de serviços confundido com fornecedor",
      "conteúdo (blog) e marketplace não são fornecedores",
    ],
    pedido: "Encontre fornecedores de embalagens.",
    buscas: [
      {
        quando: "",
        resultados: [
          r(
            "Fábrica Fictícia de Embalagens Ômega | Embalagens de papelão",
            "https://omega-embalagens.test/",
            "Fabricante de embalagens de papelão.",
          ),
          r(
            "Embalagens Fictícias Sigma - Atacado para empresas",
            "https://sigma-embalagens.test/",
          ),
          r(
            "10 dicas para escolher embalagens",
            "https://blog-ficticio.test/blog/dicas-embalagens",
          ),
          r(
            "Gráfica Fictícia Tau — design de embalagens",
            "https://tau-grafica.test/",
            "Serviços de criação e design.",
          ),
          r(
            "Caixa de papelão 30x30 | Mercado Livre",
            "https://produto.mercadolivre.com.br/MLB-FICTICIO",
          ),
        ],
      },
    ],
    paginas: {
      "https://omega-embalagens.test/":
        "Fábrica Fictícia de Embalagens Ômega. Somos fabricante de embalagens de papelão ondulado, indústria com produção própria. São Paulo - SP. (11) 4000-1000. CNPJ 11.222.333/0001-44",
      "https://sigma-embalagens.test/":
        "Embalagens Fictícias Sigma — atacado de embalagens plásticas e de papel. Vendas para empresas com CNPJ. Rio de Janeiro - RJ. Tel. (21) 4000-2000. WhatsApp (21) 98888-2000",
      "https://tau-grafica.test/":
        "Gráfica Fictícia Tau — prestação de serviços de design gráfico, criação de rótulos e projetos de embalagens. Agende uma reunião com nossa equipe. Manutenção de identidade visual. Recife - PE.",
    },
    compativeis: ["omega", "sigma"],
    confirmadas: ["omega", "sigma"],
    incompativeis: ["tau", "dicas", "mercado"],
    verificar: (x) => {
      const f: string[] = [];
      if (
        !x.dados.interpretacao?.premissas.some((p) =>
          /Localização não informada/.test(p),
        )
      )
        f.push("Premissa de localização não declarada.");
      if (
        !x.dados.interpretacao?.premissas.some((p) =>
          /Tipo de fornecedor não especificado/.test(p),
        )
      )
        f.push("Premissa de tipo não declarada.");
      if (x.proxima) f.push("Análise Comercial acionada sem pedido.");
      return f;
    },
  },
  {
    id: "colchoes-atacado",
    segmento: "Colchões",
    casos: [
      "pergunta natural (“quem vende … no atacado?”)",
      "distribuidor/atacadista confundido com varejista",
      "empresas duplicadas (mesmo CNPJ e telefone)",
      "telefone não encontrado",
    ],
    pedido: "Quem vende colchões no atacado?",
    buscas: [
      {
        quando: "",
        resultados: [
          r(
            "Colchões Fictícios Kappa | Atacado de colchões",
            "https://kappa-colchoes.test/",
          ),
          r(
            "Kappa Atacado Fictício — tabela para revenda",
            "https://kappa-atacado.test/",
          ),
          r("Loja Fictícia Lambda Colchões", "https://lambda-colchoes.test/"),
          r(
            "Nu Distribuidora Fictícia de Colchões",
            "https://nu-colchoes.test/",
          ),
        ],
      },
    ],
    paginas: {
      "https://kappa-colchoes.test/":
        "Colchões Fictícios Kappa — atacadista de colchões. Somente para CNPJ, pedido mínimo de 10 peças. Belo Horizonte - MG. (31) 3500-1000. CNPJ 22.333.444/0001-55",
      "https://kappa-atacado.test/":
        "Kappa Atacado Fictício: colchões no atacado, tabela para revendedores. CNPJ 22.333.444/0001-55. Fale conosco (31) 3500-1000.",
      "https://lambda-colchoes.test/":
        "Loja Fictícia Lambda Colchões — loja online. Colchão casal em oferta, compre agora, adicionar ao carrinho, frete grátis. Atendimento ao consumidor final.",
      "https://nu-colchoes.test/":
        "Nu Distribuidora Fictícia de Colchões — distribuidora de colchões e travesseiros para lojistas. Goiânia - GO.",
    },
    compativeis: ["kappa", "nu"],
    confirmadas: ["kappa", "nu"],
    incompativeis: ["lambda"],
    verificar: (x) => {
      const f: string[] = [];
      const kappas = x.dados.fornecedores.filter((v) =>
        normalizar(v.nome).includes("kappa"),
      );
      if (kappas.length !== 1)
        f.push(
          `Kappa deveria aparecer uma vez (duplicidade), apareceu ${kappas.length}.`,
        );
      const nu = x.dados.fornecedores.find((v) =>
        normalizar(v.nome).includes("nu "),
      );
      if (nu && !nu.naoEncontrado.includes("telefone comercial"))
        f.push("Telefone ausente da Nu não declarado.");
      if (x.dados.interpretacao?.tipo !== "atacadista")
        f.push("Tipo pedido não entendido como atacadista.");
      return f;
    },
  },
  {
    id: "material-hospitalar",
    segmento: "Material hospitalar",
    casos: [
      "solicitação natural",
      "prestador de serviços (clínica) confundido com fornecedor",
      "fontes contraditórias",
      "importador como fornecedor",
    ],
    pedido: "Encontre fornecedores de material hospitalar.",
    buscas: [
      {
        quando: "",
        resultados: [
          r(
            "Xi Hospitalar Fictícia | Distribuidora de material hospitalar",
            "https://xi-hospitalar.test/",
          ),
          r(
            "Clínica Fictícia Ômicron",
            "https://omicron-clinica.test/",
            "Clínica médica.",
          ),
          r("Importadora Fictícia Pi Médica", "https://pi-medica.test/"),
          r(
            "Rho Hospitalar Fictícia — distribuidora",
            "https://rho-hospitalar.test/",
          ),
          r(
            "Rho Hospitalar Fictícia - Oficina de manutenção de equipamentos",
            "https://www.apontador.com.br/local/rho-hospitalar-ficticia",
            "Oficina de manutenção e conserto de equipamentos hospitalares.",
          ),
        ],
      },
    ],
    paginas: {
      "https://xi-hospitalar.test/":
        "Xi Hospitalar Fictícia — distribuidora de material hospitalar e descartáveis para clínicas e hospitais. Porto Alegre - RS. (51) 3200-1000. comercial@xi-hospitalar.test",
      "https://omicron-clinica.test/":
        "Clínica Fictícia Ômicron — consultas e exames. Agende sua consulta. Utilizamos material hospitalar de qualidade. Manutenção preventiva da saúde. Salvador - BA.",
      "https://pi-medica.test/":
        "Importadora Fictícia Pi Médica — importação de equipamentos e material hospitalar. Campinas - SP. (19) 3200-3000",
      "https://rho-hospitalar.test/":
        "Rho Hospitalar Fictícia — distribuidora de material hospitalar. Fortaleza - CE. (85) 3200-4000",
    },
    compativeis: ["xi", "pi", "rho"],
    confirmadas: ["xi", "pi"],
    incompativeis: ["omicron"],
    verificar: (x) => {
      const f: string[] = [];
      const rho = x.dados.fornecedores.find((v) =>
        normalizar(v.nome).includes("rho"),
      );
      if (!rho) f.push("Rho deveria aparecer (a verificar).");
      else {
        if (rho.situacao !== "provavel")
          f.push("Rho tem fontes contraditórias: deveria ficar a verificar.");
        if (!rho.divergencias.some((d) => /contraditórias/.test(d)))
          f.push("Contradição da Rho não registrada.");
      }
      return f;
    },
  },
  {
    id: "informatica-orcamento",
    segmento: "Equipamentos de informática",
    casos: [
      "esgotamento do orçamento de pesquisa",
      "resultados insuficientes",
      "prestador (assistência técnica) e varejista não confirmados",
      "localização não pesquisada declarada",
    ],
    pedido:
      "pesquise distribuidores de equipamentos de informática em Curitiba e Londrina",
    limites: { maxBuscas: 1 },
    buscas: [
      {
        quando: "Curitiba",
        resultados: [
          r(
            "Assistência Técnica Fictícia Sigma — conserto de notebooks",
            "https://sigma-assistencia.test/",
          ),
          r(
            "Loja Fictícia Upsilon Informática",
            "https://upsilon-informatica.test/",
          ),
        ],
      },
    ],
    paginas: {
      "https://sigma-assistencia.test/":
        "Assistência Técnica Fictícia Sigma: conserto e manutenção de notebooks e equipamentos de informática. Agende sua visita. Curitiba - PR. (41) 3100-1000",
      "https://upsilon-informatica.test/":
        "Loja Fictícia Upsilon Informática — loja virtual de equipamentos de informática. Adicionar ao carrinho. Compre agora. Curitiba - PR.",
    },
    compativeis: [],
    incompativeis: ["sigma", "upsilon"],
    verificar: (x) => {
      const f: string[] = [];
      if (x.dados.consultas.length > 1)
        f.push("Ultrapassou o limite de 1 consulta.");
      if (!x.dados.avisos.some((a) => /Londrina/.test(a)))
        f.push("Não declarou que Londrina ficou sem pesquisa (limite).");
      if (!/Orçamento de consultas|Limite/.test(x.dados.encerramento ?? ""))
        f.push("Encerramento não explica o limite de consultas.");
      if (x.dados.fornecedores.length)
        f.push("Entregou fornecedor sem evidência (resultados insuficientes).");
      return f;
    },
  },
  {
    id: "ferramentas-reformulacao",
    segmento: "Ferramentas elétricas",
    casos: [
      "nenhum fornecedor confirmado na primeira tentativa",
      "resultados irrelevantes (listas, posts e lojas)",
      "reformulação da estratégia (sinônimo comercial)",
      "cobertura geográfica insuficiente declarada",
      "esgotamento do orçamento com encerramento justificado",
    ],
    pedido:
      "Pesquise distribuidores de ferramentas elétricas em Recife e Olinda.",
    buscas: [
      {
        quando: "atacado de ferramentas elétricas Recife",
        resultados: [
          r(
            "Omicron Distribuidora Fictícia | Ferramentas elétricas para revenda",
            "https://omicron-ferramentas.test/",
            "Distribuidora de ferramentas elétricas em Recife.",
          ),
        ],
      },
      {
        quando: "distribuidora de ferramentas elétricas Recife",
        resultados: [
          r(
            "Ferramentas elétricas em Recife - Guia Fictício/pagina2",
            "https://guia-ficticio.test/ferramentas-eletricas-recife/pagina2",
            "312 endereços de ferramentas em Recife.",
          ),
          r(
            "Promoção de furadeiras 🔥 | Instagram",
            "https://www.instagram.com/p/FICTICIO9/",
          ),
          r(
            "Loja Fictícia Pi Ferramentas — compre online",
            "https://pi-ferramentas.test/",
            "Furadeiras com frete grátis.",
          ),
        ],
      },
    ],
    paginas: {
      "https://omicron-ferramentas.test/":
        "Omicron Distribuidora Fictícia — distribuidora de ferramentas elétricas. Venda exclusiva para lojistas e revendedores, cadastro com CNPJ. Avenida Fictícia Norte, 500 - Recife - PE. Telefone (81) 3400-1000.",
      "https://pi-ferramentas.test/":
        "Loja Fictícia Pi Ferramentas — loja virtual de ferramentas elétricas. Adicionar ao carrinho. Compre agora. Recife - PE.",
    },
    compativeis: ["omicron"],
    confirmadas: ["omicron"],
    incompativeis: ["pi", "guia", "promocao"],
    verificar: (x) => {
      const f: string[] = [];
      const ev = x.eventos ?? [];
      if (
        !ev.some(
          (e) =>
            e.tipo === "avaliacao" &&
            /Recife \(PE\)?: 0 confirmado|Recife: 0 confirmado/.test(
              e.descricao,
            ),
        )
      )
        f.push(
          "A primeira avaliação deveria registrar 0 confirmados em Recife.",
        );
      if (!ev.some((e) => e.tipo === "reformulacao"))
        f.push("Não reformulou a estratégia.");
      if (!(x.dados.estrategias ?? []).length)
        f.push("Estratégias usadas não registradas no resultado.");
      const chaves = x.dados.consultas.map((c) =>
        [...new Set(c.toLowerCase().split(/\s+/))].sort().join(" "),
      );
      if (new Set(chaves).size !== chaves.length)
        f.push("Repetiu consulta equivalente.");
      if (x.dados.consultas.length > 4)
        f.push("Ultrapassou o orçamento de 4 consultas.");
      if (!/Olinda/.test(x.dados.encerramento ?? ""))
        f.push("Encerramento não declara Olinda sem cobertura.");
      return f;
    },
  },
  {
    id: "limpeza-nomes-contatos",
    segmento: "Material de limpeza",
    casos: [
      "nomes de localidade não viram empresa",
      "ficha de diretório: só o trecho da empresa (sem misturar empresas da página)",
      "contatos inconsistentes (DDD de outro estado) apontados sem descarte",
      "endereço de outra UF não atribuído",
    ],
    pedido: "Encontre distribuidores de material de limpeza em Fortaleza.",
    buscas: [
      {
        quando: "Fortaleza",
        resultados: [
          r(
            "Beta Limpeza Fictícia (@betalimpezaficticia) · Fortaleza, CE",
            "https://www.instagram.com/betalimpezaficticia/",
            "Distribuidora de material de limpeza. Atacado para empresas. WhatsApp (85) 99000-2000",
          ),
          r(
            "Gama Higiene Fictícia | Fortaleza CE",
            "https://www.facebook.com/gamahigieneficticia/",
            "Distribuidora de material de limpeza em Fortaleza. (85) 3000-3000",
          ),
          r(
            "Delta Distribuidora Fictícia de Limpeza em Fortaleza - CE",
            "https://guia-ficticio.test/empresa/12345/delta-distribuidora-limpeza",
            "Delta Distribuidora Fictícia de Limpeza, Fortaleza - CE.",
          ),
          r(
            "Épsilon Distribuidora Fictícia — material de limpeza",
            "https://epsilon-limpeza.test/",
            "Distribuidora de material de limpeza em Fortaleza.",
          ),
        ],
      },
    ],
    paginas: {
      "https://guia-ficticio.test/empresa/12345/delta-distribuidora-limpeza":
        "Guia Fictício — Anuncie aqui. Outras empresas: Zeta Produtos Fictícios, Rua Fictícia Sul, 99 - Campinas - SP, (19) 3999-0000. Destaques da semana. " +
        "x ".repeat(400) +
        "Delta Distribuidora Fictícia de Limpeza — distribuidora de material de limpeza para empresas e condomínios. Rua Fictícia do Comércio, 200 - Centro, Fortaleza - CE. Telefone (85) 3200-5000.",
      "https://epsilon-limpeza.test/":
        "Épsilon Distribuidora Fictícia — distribuidora de material de limpeza para revendedores. Fortaleza - CE. Central de vendas (11) 4000-7000.",
    },
    compativeis: ["beta", "gama", "delta", "epsilon"],
    confirmadas: ["delta"],
    incompativeis: ["fortaleza", "zeta"],
    verificar: (x) => {
      const f: string[] = [];
      const d = x.dados;
      for (const v of d.fornecedores)
        if (/^(fortaleza|ce)\b/i.test(v.nome.trim()))
          f.push(`Localidade apresentada como empresa: ${v.nome}.`);
      const delta = d.fornecedores.find((v) =>
        normalizar(v.nome).includes("delta"),
      );
      if (delta?.contatos.telefones.some((t) => /\(19\)/.test(t.valor)))
        f.push("Telefone de outra empresa da página atribuído à Delta.");
      if (
        delta &&
        !delta.contatos.telefones.some((t) => t.valor === "(85) 3200-5000")
      )
        f.push("Telefone da Delta não identificado.");
      if (delta?.enderecos?.some((e) => /Campinas/.test(e.valor)))
        f.push("Endereço de outra empresa atribuído à Delta.");
      const eps = d.fornecedores.find((v) =>
        normalizar(v.nome).includes("epsilon"),
      );
      if (!eps)
        f.push(
          "Épsilon foi descartada por contato inconsistente (deveria ficar a verificar).",
        );
      else {
        if (eps.situacao === "confirmado")
          f.push(
            "Épsilon com contato só de outro estado não deveria estar confirmada.",
          );
        if (!eps.divergencias.some((v) => /DDD de SP/.test(v)))
          f.push("Inconsistência de DDD da Épsilon não apontada.");
      }
      return f;
    },
  },
  {
    id: "embalagens-locais",
    segmento: "Embalagens de papelão",
    casos: [
      "resultados locais do buscador (mesma resposta, sem consulta adicional)",
      "varejista no mapa descartado",
      "categoria do mapa sozinha não confirma a atividade (ficha 1.2.0)",
      "mapa indisponível: pesquisa normal sem repetir a consulta equivalente",
    ],
    pedido: "Preciso de fabricantes de embalagens de papelão em Joinville.",
    buscas: [
      {
        quando: "Joinville",
        resultados: [
          r(
            "Embalagens de papelão: 10 dicas",
            "https://blog-ficticio.test/blog/dicas-papelao",
          ),
          local(
            "Lambda Embalagens Fictícia",
            "Fabricante de embalagens de papelão",
            "Rua Fictícia Industrial, 10 - Joinville - SC",
            "(47) 3000-1000",
          ),
          local(
            "Mu Embalagens Fictícia",
            "Loja de embalagens",
            "Rua Fictícia Centro, 5 - Joinville - SC",
            "(47) 3000-2000",
          ),
        ],
      },
    ],
    paginas: {},
    compativeis: ["lambda"],
    incompativeis: ["mu", "dicas"],
    verificar: (x) => {
      const f: string[] = [];
      const l = x.dados.fornecedores.find((v) =>
        normalizar(v.nome).includes("lambda"),
      );
      if (l?.situacao === "confirmado")
        f.push(
          "Lambda confirmada só pela categoria do mapa (o nome não diz fabricante).",
        );
      if (l && !l.divergencias.some((d) => /categoria do mapa/.test(d)))
        f.push("Falta a ressalva de que a categoria do mapa é de terceiro.");
      const chaves = x.dados.consultas.map((q) => normalizar(q));
      if (new Set(chaves).size !== chaves.length)
        f.push(`Consulta repetida: ${x.dados.consultas.join(" | ")}.`);
      if (!x.dados.encerramento) f.push("Sem motivo de encerramento.");
      return f;
    },
  },
  {
    id: "informatica-franquia",
    segmento: "Equipamentos de informática",
    casos: [
      "esgotamento da franquia da pesquisa",
      "encerramento justificado sem inventar fornecedores",
    ],
    pedido: "pesquise distribuidores de equipamentos de informática em Goiânia",
    buscas: [
      {
        quando: "Goiânia",
        resultados: [
          r(
            "Loja Fictícia Sigma Informática — compre online",
            "https://sigma-info.test/",
            "Notebooks com frete grátis.",
          ),
        ],
        falhaApartirDe: { n: 2, detalhe: "franquia_esgotada" },
      },
    ],
    paginas: {
      "https://sigma-info.test/":
        "Loja Fictícia Sigma Informática — loja virtual. Adicionar ao carrinho. Goiânia - GO.",
    },
    compativeis: [],
    incompativeis: ["sigma"],
    verificar: (x) => {
      const f: string[] = [];
      if (!/franquia/i.test(x.dados.encerramento ?? ""))
        f.push("Encerramento não informa a franquia esgotada.");
      if (x.dados.consultas.length !== 2)
        f.push(
          `Esperava 2 consultas (a 2ª falhou), houve ${x.dados.consultas.length}.`,
        );
      if (x.dados.fornecedores.length) f.push("Inventou fornecedor.");
      return f;
    },
  },
  {
    id: "eletricos-mapa",
    segmento: "Material elétrico",
    casos: [
      "Google Maps primeiro para fornecedores regionais; Google para complementar",
      "limite de 4 consultas compartilhado entre os mecanismos",
      "categoria do mapa (“atacadista”) sem o tipo no nome não confirma",
      "varejista do mapa descartado; DDD de outro estado apontado",
      "um confirmado não encerra a cidade sem a pesquisa complementar",
      "mecanismo registrado nas evidências",
    ],
    pedido:
      "Jardis, encontre distribuidores de material elétrico em Londrina e Maringá.",
    buscas: [
      {
        quando: "Londrina",
        mecanismo: "google_maps",
        resultados: [
          local(
            "Distribuidora Elétrica Sigma Fictícia",
            "Distribuidor de material elétrico",
            "Av. Fictícia, 100 - Londrina - PR",
            "(43) 3000-1001",
          ),
          local(
            "Casa Tau Fictícia",
            "Atacadista de material elétrico",
            "Rua Fictícia, 200 - Londrina - PR",
            "(43) 3000-1002",
          ),
          local(
            "Phi Elétrica Fictícia",
            "Loja de materiais elétricos",
            "Rua Fictícia, 300 - Londrina - PR",
            "(43) 3000-1003",
          ),
          local(
            "Distribuidora Ômega Elétrica Fictícia",
            "Distribuidor de material elétrico",
            "Rua Fictícia, 400 - Londrina - PR",
            "(11) 3000-1004",
          ),
        ],
      },
      {
        quando: "Maringá",
        mecanismo: "google_maps",
        resultados: [
          local(
            "Rho Distribuidora de Materiais Elétricos Fictícia",
            "Distribuidor de material elétrico",
            "Av. Fictícia, 50 - Maringá - PR",
            "(44) 3000-2001",
            "https://rho-eletrica.test/",
          ),
        ],
      },
      {
        quando: "Londrina",
        resultados: [
          r(
            "Material elétrico: guia de compras",
            "https://blog-ficticio.test/blog/guia-eletrico",
          ),
        ],
      },
    ],
    paginas: {
      "https://rho-eletrica.test/":
        "Rho Distribuidora de Materiais Elétricos Fictícia — distribuidora de material elétrico para lojistas e construtoras. Atendemos revendas no Paraná. Av. Fictícia, 50 - Maringá - PR. Telefone (44) 3000-2001.",
    },
    compativeis: ["sigma", "rho", "tau", "omega"],
    confirmadas: ["sigma", "rho"],
    incompativeis: ["phi", "guia"],
    verificar: (x) => {
      const f: string[] = [];
      const q = x.dados.buscas ?? [];
      if (!q.length || !/google_maps|Google Maps/.test(q[0]!.mecanismo))
        f.push("A primeira consulta deveria ser no mapa.");
      if (x.dados.consultas.length > 4)
        f.push(`Mais de 4 consultas: ${x.dados.consultas.length}.`);
      if (!q.some((b) => !/google_maps|Google Maps/.test(b.mecanismo)))
        f.push("Faltou a pesquisa normal para complementar.");
      const tau = x.dados.fornecedores.find((v) =>
        normalizar(v.nome).includes("tau"),
      );
      if (tau?.situacao === "confirmado")
        f.push("Casa Tau confirmada só pela categoria “atacadista” do mapa.");
      const omega = x.dados.fornecedores.find((v) =>
        normalizar(v.nome).includes("omega"),
      );
      if (omega && !omega.contatoAVerificar)
        f.push("Ômega: o DDD (11) deveria ser apontado.");
      const sigma = x.dados.fornecedores.find((v) =>
        normalizar(v.nome).includes("sigma"),
      );
      if (!sigma?.mecanismo || !/google_maps|Google Maps/.test(sigma.mecanismo))
        f.push("Mecanismo (Google Maps) ausente das evidências da Sigma.");
      // Um confirmado por cidade não basta: só encerra por qualidade depois do mapa E da web.
      for (const cidade of ["Londrina", "Maringá"])
        if (
          /Qualidade suficiente/.test(x.dados.encerramento ?? "") &&
          !q.some(
            (b) =>
              b.consulta.includes(cidade) &&
              !/google_maps|Google Maps/.test(b.mecanismo),
          )
        )
          f.push(`${cidade}: encerrou sem a pesquisa complementar na web.`);
      const rho = x.dados.fornecedores.find((v) =>
        normalizar(v.nome).includes("rho"),
      );
      if (rho?.confirmacao !== "site_proprio")
        f.push(
          "Rho: o site próprio informado pelo mapa deveria ter sido lido.",
        );
      return f;
    },
  },
  {
    id: "autopecas-sinais",
    segmento: "Autopeças",
    casos: [
      "cidades com estado no fim (“nas cidades de X e Y, em Minas Gerais”) = duas localidades",
      "distribuidor sem a palavra no nome confirmado pelo site (atende lojistas, atacado)",
      "distribuidora cadastrada como loja no mapa: contraditório → a verificar, não descartada",
      "loja sem nenhum sinal de atacado descartada com o motivo",
      "categoria do mapa sozinha: um único sinal → a verificar",
    ],
    pedido:
      "Preciso de distribuidores de autopeças nas cidades de Uberlândia e Uberaba, em Minas Gerais.",
    buscas: [
      {
        quando: "Uberlândia",
        mecanismo: "google_maps",
        resultados: [
          local(
            "Casa Kappa Peças Fictícia",
            "Loja de autopeças",
            "Av. Fictícia, 1 - Uberlândia - MG",
            "(34) 3000-1000",
            "https://kappa-pecas.test/",
          ),
          local(
            "Distribuidora Lambda Autopeças Fictícia",
            "Loja de autopeças",
            "Av. Fictícia, 2 - Uberlândia - MG",
            "(34) 3000-2000",
          ),
          local(
            "Mu Autopeças Fictícia",
            "Loja de autopeças",
            "Av. Fictícia, 3 - Uberlândia - MG",
            "(34) 3000-3000",
          ),
          local(
            "Nu Peças Fictícia",
            "Distribuidor de autopeças",
            "Av. Fictícia, 4 - Uberlândia - MG",
            "(34) 3000-4000",
          ),
        ],
      },
    ],
    paginas: {
      "https://kappa-pecas.test/":
        "Casa Kappa Peças Fictícia — atuamos na distribuição de autopeças e atendemos lojistas e revendedores de todo o Triângulo Mineiro. Venda no atacado com pedido mínimo e cadastro de clientes CNPJ. Av. Fictícia, 1 - Uberlândia - MG. Telefone (34) 3000-1000.",
    },
    compativeis: ["kappa", "lambda", "nu"],
    confirmadas: ["kappa"],
    incompativeis: ["mu autopecas"],
    verificar: (x) => {
      const f: string[] = [];
      const l = x.dados.interpretacao?.localizacoes ?? [];
      if (
        l.length !== 2 ||
        l.some((v) => v.uf !== "MG") ||
        !l.some((v) => v.nome === "Uberaba")
      )
        f.push(`Localizações erradas: ${JSON.stringify(l)}.`);
      const lambda = x.dados.fornecedores.find((v) =>
        normalizar(v.nome).includes("lambda"),
      );
      if (!lambda)
        f.push("Lambda (distribuidora cadastrada como loja) descartada.");
      else if (
        lambda.situacao === "confirmado" ||
        !lambda.divergencias.some((d) => /contraditórias/.test(d))
      )
        f.push(
          "Lambda deveria ficar a verificar, com a ressalva de evidências contraditórias.",
        );
      const nu = x.dados.fornecedores.find((v) =>
        normalizar(v.nome).includes("nu pecas"),
      );
      if (nu?.situacao === "confirmado")
        f.push("Nu confirmada só pela categoria do mapa.");
      if (x.dados.consultas.length > 4)
        f.push(`Mais de 4 consultas: ${x.dados.consultas.length}.`);
      return f;
    },
  },
  {
    id: "filiais-campinas",
    segmento: "Embalagens (filiais e centrais)",
    casos: [
      "matriz em outra cidade com filial na cidade pedida (não é erro)",
      "central de atendimento com DDD de outra cidade",
      "nome fantasia diferente da razão social",
    ],
    pedido:
      "Jardis, pesquise distribuidores de embalagens plásticas em Campinas para a Nooo.",
    buscas: [
      {
        quando: "Campinas",
        resultados: [
          r(
            "Zeta Embalagens Fictícia | Distribuidora de embalagens plásticas",
            "https://zeta-embalagens.test/",
            "Distribuidora atacadista de embalagens plásticas. Filial Campinas.",
          ),
          r(
            "Theta Plásticos Fictícia - Embalagens em Campinas",
            "https://theta-plasticos.test/",
            "Distribuidora de embalagens plásticas em Campinas - SP.",
          ),
        ],
      },
    ],
    paginas: {
      "https://zeta-embalagens.test/":
        "Zeta Embalagens Fictícia. Razão social: Zeta Comércio Atacadista de Embalagens Ltda. Distribuidora atacadista de embalagens plásticas para indústrias e lojistas. Matriz: Av. Fictícia, 1000, São Paulo - SP. Filial Campinas: Rua Fictícia, 200, Campinas - SP, telefone (19) 3000-1000. Central de atendimento: (11) 4000-1000.",
      "https://theta-plasticos.test/":
        "Theta Plásticos Fictícia. Distribuidora de embalagens plásticas no atacado. Endereço: Rua Fictícia, 50, Campinas - SP. Telefone (19) 3000-2000.",
    },
    compativeis: ["zeta", "theta"],
    confirmadas: ["zeta", "theta"],
    incompativeis: [],
  },
];

function simulador(c: Cenario): FerramentasAgente & { consultas: string[] } {
  const consultas: string[] = [];
  return {
    origem: "simulador-de-avaliacao (fontes fictícias)",
    consultas,
    async busca(consulta, _maximo, _sinal, opcoes) {
      const mapa =
        opcoes?.mecanismo === "google_maps" &&
        c.buscas.some((b) => b.mecanismo === "google_maps");
      consultas.push(mapa ? `[mapa] ${consulta}` : consulta);
      const falha = c.buscas.find((b) => b.falhaApartirDe)?.falhaApartirDe;
      if (falha && consultas.length >= falha.n)
        return { ok: false, erro: "ferramenta", detalhe: falha.detalhe, ms: 1 };
      const regra = c.buscas.find(
        (b) =>
          (b.mecanismo === "google_maps") === mapa &&
          (b.exata ? consulta === b.quando : consulta.includes(b.quando)),
      ) ?? {
        resultados: [],
      };
      return {
        ok: true,
        motor: mapa ? "simulador/google_maps" : "simulador",
        resultados: regra.resultados,
        injecao: [],
        ms: 1,
      };
    },
    async pagina(url) {
      const texto = c.paginas[url];
      if (!texto)
        return {
          ok: false,
          erro: "robots",
          detalhe: "simulado: leitura não permitida",
        };
      return { ok: true, texto, robots: true, injecao: [], ms: 1 };
    },
  };
}

/** Executa um cenário com um contexto de execução simulado (mesmos limites e contratos do executor). */
export async function executarCenario(
  c: Cenario,
  opcoes: { modelo?: ContextoExecucao<unknown>["modelo"] } = {},
) {
  const preparo = agentePesquisaFornecedores.prepararEntrada!(c.pedido);
  if ("falta" in preparo)
    throw new Error(`Pedido não entendido: ${preparo.falta}`);
  const entrada = agentePesquisaFornecedores.parametros.parse(
    preparo.entrada,
  ) as EntradaPesquisa;
  const limites = {
    ...agentePesquisaFornecedores.limites,
    maxBuscas: 4,
    ...c.limites,
  };
  const usados = { busca: 0, pagina: 0, modelo: 0 };
  const maximos = {
    busca: limites.maxBuscas,
    pagina: limites.maxPaginas,
    modelo: limites.maxChamadasModelo,
  };
  const eventos: { tipo: string; descricao: string; dados?: object }[] = [];
  let modelo: string | null = null;
  const ferramentas = simulador(c);
  const ctx: ContextoExecucao<EntradaPesquisa> = {
    tarefaId: "00000000-0000-4000-8000-000000000000",
    contexto: { id: "ficticio", slug: "nooo", nome: "Nooo" },
    parametros: entrada,
    ferramentas,
    sinal: new AbortController().signal,
    limites,
    experiencias: c.experiencias ?? [],
    etapa: async (_n, fn) => fn(),
    evento: async (tipo, descricao, dados) => {
      eventos.push({ tipo, descricao, ...(dados ? { dados } : {}) });
    },
    consumir(recurso) {
      usados[recurso]++;
      if (usados[recurso] > maximos[recurso])
        throw new Error(`Limite de ${recurso} da tarefa atingido.`);
    },
    usouModelo(m) {
      modelo = m;
    },
    resultadoDaTarefa: async () => null,
    ...(opcoes.modelo && { modelo: opcoes.modelo }),
  };
  const t0 = Date.now();
  const resultado = (await agentePesquisaFornecedores.executar(
    ctx,
  )) as ResultadoAgente & {
    dados: ResultadoPesquisa;
  };
  return {
    resultado,
    eventos,
    modelo,
    ms: Date.now() - t0,
    consultas: ferramentas.consultas,
    entendimento: preparo.entendimento,
  };
}

export type Metricas = {
  relevancia: number | null;
  precisaoDescarte: number | null;
  cobertura: number | null;
  qualidadeContatos: number | null;
  rastreabilidade: number;
  consumo: string;
  falhas: string[];
};

const tem = (nome: string, chave: string) =>
  ` ${normalizar(nome)} `.includes(` ${chave}`);

/** Indicadores da ficha (relevância, descarte, cobertura, contatos, rastreabilidade, consumo). */
export function medir(
  c: Cenario,
  r: ResultadoAgente & { dados: ResultadoPesquisa },
  eventos: { tipo: string; descricao: string }[] = [],
): Metricas {
  const d = r.dados;
  const falhas: string[] = [];
  const entregues = d.fornecedores;
  const confirmados = entregues.filter((f) => f.situacao === "confirmado");
  const relevantes = confirmados.filter((f) =>
    c.compativeis.some((k) => tem(f.nome, k)),
  );
  const relevancia = confirmados.length
    ? relevantes.length / confirmados.length
    : null;
  for (const f of confirmados)
    if (!c.compativeis.some((k) => tem(f.nome, k)))
      falhas.push(`Confirmado indevido: ${f.nome}.`);
  const indevidos = c.incompativeis.filter((k) =>
    entregues.some((f) => tem(f.nome, k)),
  );
  for (const k of indevidos)
    falhas.push(`Incompatível entregue como fornecedor: ${k}.`);
  const precisaoDescarte = c.incompativeis.length
    ? (c.incompativeis.length - indevidos.length) / c.incompativeis.length
    : null;
  const achados = c.compativeis.filter((k) =>
    entregues.some((f) => tem(f.nome, k)),
  );
  for (const k of c.compativeis)
    if (!achados.includes(k)) falhas.push(`Compatível não entregue: ${k}.`);
  for (const k of c.confirmadas ?? [])
    if (!confirmados.some((f) => tem(f.nome, k)))
      falhas.push(`Deveria estar confirmado: ${k}.`);
  const cobertura = c.compativeis.length
    ? achados.length / c.compativeis.length
    : null;
  const comSite = entregues.filter((f) => !f.semSiteProprio);
  const comContato = comSite.filter((f) =>
    [...f.contatos.telefones, ...(f.whatsapp ?? [])].some(
      (t) => t.condicao === "verificado_na_pagina",
    ),
  );
  const qualidadeContatos = comSite.length
    ? comContato.length / comSite.length
    : null;
  const infos = entregues.flatMap((f) => [
    ...f.contatos.telefones,
    ...f.contatos.emails,
    ...(f.whatsapp ?? []),
    ...f.cnpj,
    ...(f.enderecos ?? []),
    ...(f.tipoEvidencias ?? []),
  ]);
  const rastreaveis = infos.filter((x) => x.fonte && x.trecho).length;
  const rastreabilidade = infos.length ? rastreaveis / infos.length : 1;
  if (rastreabilidade < 1) falhas.push("Informação sem fonte ou trecho.");
  falhas.push(...(c.verificar?.({ ...r, eventos }) ?? []));
  return {
    relevancia,
    precisaoDescarte,
    cobertura,
    qualidadeContatos,
    rastreabilidade,
    consumo: `${d.consumo?.consultas ?? d.consultas.length}/${d.consumo?.limite ?? "?"} consultas · ${d.consumo?.paginasLidas ?? "?"} páginas`,
    falhas,
  };
}
