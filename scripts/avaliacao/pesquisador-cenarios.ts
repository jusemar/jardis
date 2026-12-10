// Avaliação PROFISSIONAL do agente 01 — Pesquisa de Fornecedores (ficha 1.0.0, 2026-12-10).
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
  buscas: { quando: string; resultados: ResultadoBusca[] }[];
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
  verificar?: (r: ResultadoAgente & { dados: ResultadoPesquisa }) => string[];
};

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
      if (d.consultas.length !== 2)
        f.push(
          `Esperava 2 consultas (uma por cidade), houve ${d.consultas.length}.`,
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
      if (!/Limite/.test(x.dados.encerramento ?? ""))
        f.push("Encerramento não explica o limite de consultas.");
      if (x.dados.fornecedores.length)
        f.push("Entregou fornecedor sem evidência (resultados insuficientes).");
      return f;
    },
  },
];

function simulador(c: Cenario): FerramentasAgente & { consultas: string[] } {
  const consultas: string[] = [];
  return {
    origem: "simulador-de-avaliacao (fontes fictícias)",
    consultas,
    async busca(consulta) {
      consultas.push(consulta);
      const regra = c.buscas.find((b) => consulta.includes(b.quando)) ?? {
        resultados: [],
      };
      return {
        ok: true,
        motor: "simulador",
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
export async function executarCenario(c: Cenario) {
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
  falhas.push(...(c.verificar?.(r) ?? []));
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
