// Qualificação básica de candidatos (fichas 1.0.0 e 1.1.0): decide, com evidência, se cada empresa é um
// fornecedor CONFIRMADO, PROVÁVEL (a verificar) ou DESCARTADO, e une duplicidades. Puro: as leituras
// e a proposta do modelo chegam prontas; nada aqui acessa rede ou banco.
import { normalizar } from "@/features/conhecimento/lib/texto";

import type {
  EfeitoExperiencia,
  ExperienciaAprovada,
} from "../../types/agente";
import {
  type Achado,
  cnpjs,
  condicoes,
  dominio,
  emails,
  localizacoes,
  mencionaProduto,
  precosDoProduto,
  telefones,
} from "../extracao-pagina";
import {
  classificarTipo,
  enderecos,
  nucleoDoNome,
  tipoAncorado,
  type TipoClassificado,
  verificarLocal,
  whatsapps,
} from "./classificacao";
import {
  blocoDaEmpresa,
  formaDeDiretorio,
  telefoneDeOutroEstado,
  ufDe,
  ufDoEndereco,
} from "./identidade";
import {
  compatibilidade,
  type Interpretacao,
  ROTULO_TIPO,
  type TipoFornecedor,
  TIPOS_FORNECEDOR,
} from "./interpretacao";
import type { Descartado, FornecedorEncontrado, Informacao } from "./tipos";

export type PropostaModelo = {
  oferece: "sim" | "nao" | "incerto";
  tipo: string | null;
  nome: string | null;
} | null;

type Avaliacao = { aceito: FornecedorEncontrado } | { descartado: Descartado };

function info(
  a: Achado,
  fonte: string,
  condicao: Informacao["condicao"],
): Informacao {
  return { valor: a.valor, trecho: a.trecho, fonte, condicao };
}

/** Correção aprovada que se aplica a esta empresa (mesmo domínio ou mesmo núcleo de nome). */
export function correcaoPara(
  experiencias: ExperienciaAprovada[],
  alvo: { dominio: string; nome: string },
  extras: string[],
): ExperienciaAprovada | null {
  const nucleo = nucleoDoNome(alvo.nome, extras);
  return (
    experiencias.find((e) => {
      if (e.tipo !== "correcao") return false;
      const ef: EfeitoExperiencia = e.efeito ?? {};
      if (ef.dominio && dominio(`https://${ef.dominio}`) === alvo.dominio)
        return true;
      return (
        !!ef.nome &&
        nucleo.length >= 3 &&
        nucleoDoNome(ef.nome, extras) === nucleo
      );
    }) ?? null
  );
}

function aplicarCorrecao(
  t: TipoClassificado,
  c: ExperienciaAprovada | null,
): TipoClassificado {
  const nova = c?.efeito?.classificacao;
  if (!c || !nova || !(TIPOS_FORNECEDOR as readonly string[]).includes(nova))
    return t;
  return {
    tipo: nova as TipoFornecedor,
    origem: "correcao",
    evidencias: [
      {
        valor: nova,
        trecho: `correção aprovada pelo proprietário em ${c.aprovadaEm.slice(0, 10)}: ${c.conteudo}`,
      },
    ],
    pontos: t.pontos,
  };
}

/**
 * Coerência dos contatos e endereços com a localidade da empresa. Nunca descarta contato legítimo:
 * telefone com DDD de outro estado vai para o fim da lista com ressalva; endereço publicado em outra
 * UF não é atribuído à empresa (costuma ser de outra empresa listada na mesma página).
 */
export function aplicarCoerencia(f: FornecedorEncontrado, i: Interpretacao) {
  const pedidaUf =
    i.localizacoes.find((l) =>
      normalizar(f.cidade ?? "").startsWith(normalizar(l.nome)),
    )?.uf ?? null;
  const uf = ufDe(f.cidade) ?? pedidaUf;
  if (!uf) return;
  const avaliar = (lista: Informacao[] = [], rotulo: string) => {
    const boas: Informacao[] = [];
    const outras: Informacao[] = [];
    for (const t of lista) {
      const de = telefoneDeOutroEstado(t.valor, uf);
      if (de) {
        outras.push(t);
        f.divergencias.push(
          `${rotulo} ${t.valor} tem DDD de ${de}, não de ${uf}: pode ser de outra empresa da página ou de uma filial; confirme.`,
        );
      } else boas.push(t);
    }
    return { boas, outras, todas: [...boas, ...outras] };
  };
  const tel = avaliar(f.contatos.telefones, "Telefone");
  const zap = avaliar(f.whatsapp, "WhatsApp");
  f.contatos.telefones = tel.todas;
  f.whatsapp = zap.todas;
  if (
    (tel.outras.length || zap.outras.length) &&
    !tel.boas.length &&
    !zap.boas.length
  )
    f.contatoAVerificar = true;
  const enderecosBons: Informacao[] = [];
  for (const e of f.enderecos ?? []) {
    const ufEnd = ufDoEndereco(e.valor);
    if (ufEnd && ufEnd !== uf)
      f.divergencias.push(
        `Endereço em ${ufEnd} não atribuído à empresa (${e.valor.slice(0, 80)}): a página lista outras empresas.`,
      );
    else enderecosBons.push(e);
  }
  f.enderecos = enderecosBons;
}

/**
 * Confirmação por fonte de TERCEIROS (ficha de diretório, resultado local, resumo do buscador): só
 * quando o próprio NOME da empresa declara o tipo (ex.: "… Distribuidora de …"), a localidade está
 * confirmada por endereço/cidade, o produto aparece e há contato coerente com a região.
 */
type FonteSinal = { origem: string; texto: string };

/**
 * Sinais da atividade, um por FONTE independente (nome, categoria do mapa, resumo, página). Uma fonte
 * pode trazer sinais dos dois lados (“atacado e varejo”). O nome é retirado dos demais textos para a
 * mesma palavra não contar duas vezes.
 */
export function sinaisDoTipo(
  i: Interpretacao,
  nome: string,
  fontes: FonteSinal[],
): {
  compativeis: string[];
  incompativeis: string[];
  /** Tipo compatível mais sustentado (quantidade de fontes) e quantas ocorrências o apoiam. */
  melhor: { tipo: TipoFornecedor; ocorrencias: number } | null;
} {
  const compativeis: string[] = [];
  const incompativeis: string[] = [];
  const apoio = new Map<TipoFornecedor, number>();
  const nucleo = normalizar(nome);
  for (const f of fontes) {
    let texto = normalizar(f.texto);
    if (f.origem !== "nome" && nucleo.length >= 4)
      texto = texto.split(nucleo).join(" ");
    if (!texto.trim()) continue;
    const t = classificarTipo({ identidade: "", conteudo: texto });
    const tipos = new Map(
      (Object.entries(t.pontos) as [TipoFornecedor, number][]).filter(
        ([, n]) => n > 0,
      ),
    );
    // Categoria do mapa “Loja de …” sem outro sinal: indica varejo (sinal, não prova).
    if (
      f.origem === "categoria do mapa" &&
      /^\s*loja\b/.test(texto) &&
      !tipos.size
    )
      tipos.set("varejista", 1);
    const lados = new Set<string>();
    for (const [tipo, n] of tipos) {
      const c = compatibilidade(i.tipo, tipo);
      if (c === "compativel" || c === "parcial") {
        apoio.set(tipo, (apoio.get(tipo) ?? 0) + n);
        if (!lados.has("c"))
          compativeis.push(`${f.origem} (${ROTULO_TIPO[tipo]})`);
        lados.add("c");
      } else if (c === "incompativel") {
        if (!lados.has("i"))
          incompativeis.push(`${f.origem} (${ROTULO_TIPO[tipo]})`);
        lados.add("i");
      }
    }
  }
  const melhor = [...apoio].sort((a, b) => b[1] - a[1])[0];
  return {
    compativeis,
    incompativeis,
    melhor: melhor ? { tipo: melhor[0], ocorrencias: melhor[1] } : null,
  };
}

/**
 * Aplica os sinais ao tipo decidido. Contraditórios → tipo compatível COM ressalva e pendência (nunca
 * confirmado, nunca descartado só pelo nome/categoria); só compatíveis → tipo compatível quando o
 * classificador ficou indeterminado. Um tipo incompatível decidido pelo conteúdo só é revertido com
 * apoio real (nome/categoria compatível ou duas ocorrências).
 */
function aplicarSinais(
  f: FornecedorEncontrado,
  t: TipoClassificado,
  s: ReturnType<typeof sinaisDoTipo>,
  i: Interpretacao,
): TipoClassificado {
  f.sinaisTipo = { compativeis: s.compativeis, incompativeis: s.incompativeis };
  if (!s.melhor || t.origem === "correcao") return t;
  const forte =
    s.melhor.ocorrencias >= 2 ||
    s.compativeis.some((x) => /^(nome|categoria do mapa)/.test(x));
  const atual =
    t.tipo === "indeterminado" ? null : compatibilidade(i.tipo, t.tipo);
  const novo = (): TipoClassificado => ({
    tipo: s.melhor!.tipo,
    origem: "conteudo",
    evidencias: t.evidencias,
    pontos: t.pontos,
  });
  if (s.compativeis.length && s.incompativeis.length) {
    f.divergencias.push(
      `Evidências contraditórias sobre a atividade: ${s.compativeis.join(", ")} × ${s.incompativeis.join(", ")} — pode atuar no atacado e no varejo; confirme.`,
    );
    if (atual === "incompativel" && !forte) return t;
    return atual === "compativel" || atual === "parcial" ? t : novo();
  }
  if (!atual && s.compativeis.length) return novo();
  return t;
}

function confirmavelPorTerceiros(f: FornecedorEncontrado, t: TipoClassificado) {
  const sinais = f.sinaisTipo;
  return (
    (sinais
      ? sinais.compativeis.length >= 2 && !sinais.incompativeis.length
      : t.origem === "identidade") &&
    f.compatibilidade === "compativel" &&
    f.localSituacao === "confirmada" &&
    f.vendeOProduto === "sim" &&
    !f.contatoAVerificar &&
    (f.contatos.telefones.length > 0 || (f.whatsapp?.length ?? 0) > 0)
  );
}

/** Decisão final a partir do tipo, da oferta e da localização (as mesmas regras para todas as fontes). */
function decidir(
  i: Interpretacao,
  f: FornecedorEncontrado,
  t: TipoClassificado,
  correcao: ExperienciaAprovada | null,
  podeConfirmar: boolean,
): Avaliacao {
  const desc = (motivo: string, evidencia?: string): Avaliacao => ({
    descartado: {
      nome: f.nome,
      url: f.site,
      tipo: t.tipo,
      motivo,
      ...(evidencia ? { evidencia } : {}),
    },
  });
  if (correcao?.efeito?.excluir)
    return desc(`correção aprovada pelo proprietário: ${correcao.conteudo}`);
  if (f.vendeOProduto === "nao") return desc(`não oferece ${i.produto}`);
  const compat = compatibilidade(i.tipo, t.tipo);
  f.compatibilidade = compat;
  if (compat === "incompativel" && t.tipo !== "indeterminado")
    return desc(
      `é ${ROTULO_TIPO[t.tipo]}, não ${ROTULO_TIPO[i.tipo]}`,
      t.evidencias[0]?.trecho,
    );
  if (f.localSituacao === "divergente")
    return desc(`fora da localização pedida (publica: ${f.localEvidencia})`);
  const pendencias: string[] = [];
  const terceiros = confirmavelPorTerceiros(f, t);
  if (f.tipoFonte === "site_nao_lido" && !terceiros)
    pendencias.push("página não pôde ser lida (evidência só do buscador)");
  else if (
    (f.tipoFonte === "ficha_diretorio" || f.tipoFonte === "local_empresa") &&
    !terceiros
  )
    pendencias.push(
      "fonte de terceiros (diretório/guia ou mapa): confirme no site ou por telefone",
    );
  else if (f.semSiteProprio && !terceiros)
    pendencias.push("sem site próprio lido (evidência só do buscador)");
  if (f.contatoAVerificar)
    pendencias.push("contato a verificar (DDD de outro estado)");
  if (f.sinaisTipo?.compativeis.length && f.sinaisTipo.incompativeis.length)
    pendencias.push("evidências contraditórias sobre a atividade");
  else if (
    !terceiros &&
    !podeConfirmar &&
    f.sinaisTipo?.compativeis.length === 1 &&
    t.tipo !== "indeterminado"
  )
    pendencias.push(
      `atividade indicada por um único sinal (${f.sinaisTipo.compativeis[0]})`,
    );
  if (t.tipo === "indeterminado")
    pendencias.push("tipo de fornecedor não confirmado");
  if (compat === "parcial")
    pendencias.push(
      `compatível com ressalva: é ${ROTULO_TIPO[t.tipo as TipoFornecedor]}`,
    );
  if (f.vendeOProduto === "incerto")
    pendencias.push(`oferta de ${i.produto} não confirmada`);
  if (f.localSituacao === "nao_confirmada")
    pendencias.push("localização não confirmada");
  f.pendencias = pendencias;
  f.situacao =
    (podeConfirmar || terceiros) && !pendencias.length
      ? "confirmado"
      : "provavel";
  if (f.situacao === "confirmado")
    f.confirmacao = podeConfirmar ? "site_proprio" : "fonte_terceiros";
  return { aceito: f };
}

function preencherNaoEncontrado(f: FornecedorEncontrado, i: Interpretacao) {
  const n: string[] = [];
  if (!f.contatos.telefones.length) n.push("telefone comercial");
  if (!f.whatsapp?.length) n.push("WhatsApp");
  if (!f.contatos.emails.length) n.push("e-mail");
  if (!f.enderecos?.length) n.push("endereço");
  if (!f.cnpj.length) n.push("CNPJ");
  if (f.semSiteProprio) n.push("site próprio");
  if (
    i.informacoesExtras.includes("preços publicados") &&
    !f.precosPublicados.length
  )
    n.push("preço publicado");
  f.naoEncontrado = n;
}

/** Página lida de um site próprio. */
export function avaliarPagina(p: {
  i: Interpretacao;
  url: string;
  titulo: string;
  resumo: string;
  texto: string;
  suspeita: boolean;
  nome: string;
  nomeOrigem: FornecedorEncontrado["nomeOrigem"];
  modelo: PropostaModelo;
  experiencias: ExperienciaAprovada[];
  /** Ficha de diretório: só o trecho da empresa é usado (evita misturar empresas da mesma página). */
  diretorio?: boolean;
}): Avaliacao {
  const { i, url } = p;
  const texto = p.diretorio ? blocoDaEmpresa(p.texto, p.nome) : p.texto;
  const extras = [i.produto, ...i.localizacoes.map((l) => l.nome)];
  const tudo = `${p.titulo} ${p.resumo} ${texto}`;
  const menciona = mencionaProduto(tudo, i.produto);
  let vende: FornecedorEncontrado["vendeOProduto"] = menciona ? "sim" : "nao";
  if (p.modelo) {
    if (menciona && p.modelo.oferece === "nao") vende = "incerto";
    if (!menciona && p.modelo.oferece === "sim") vende = "incerto";
  }
  let t = classificarTipo({
    identidade: `${p.nome} ${p.titulo} ${dominio(url)}`,
    conteudo: `${texto} ${p.resumo}`,
  });
  if (t.tipo === "indeterminado" && p.modelo?.tipo) {
    const ancora = tipoAncorado(p.modelo.tipo, texto);
    if (ancora)
      t = {
        tipo: p.modelo.tipo as TipoFornecedor,
        origem: "modelo",
        evidencias: [ancora],
        pontos: t.pontos,
      };
  }
  const correcao = correcaoPara(
    p.experiencias,
    { dominio: dominio(url), nome: p.nome },
    extras,
  );
  t = aplicarCorrecao(t, correcao);
  const v = (a: Achado[]) => a.map((x) => info(x, url, "verificado_na_pagina"));
  const zap = v(whatsapps(texto));
  const tels = v(telefones(texto)).filter(
    (x) => !zap.some((z) => z.valor === x.valor),
  );
  const locais = localizacoes(texto);
  const local = verificarLocal({
    pedidas: i.localizacoes,
    locaisPublicados: locais
      .map((x) => x.valor)
      .filter((x) => !x.startsWith("CEP")),
    texto: `${p.titulo} ${texto}`,
    url,
  });
  const precos = v(precosDoProduto(texto, i.produto));
  const doBuscador = precosDoProduto(p.resumo, i.produto);
  const divergencias: string[] = [];
  if (
    doBuscador.length &&
    precos.length &&
    !doBuscador.some((b) => precos.some((x) => x.valor === b.valor))
  )
    divergencias.push(
      `Preço no resumo do buscador (${doBuscador.map((b) => b.valor).join(", ")}) difere do lido na página (${precos.map((x) => x.valor).join(", ")}).`,
    );
  if (!precos.length && doBuscador.length)
    precos.push(...doBuscador.map((x) => info(x, url, "trecho_do_buscador")));
  if (
    p.modelo?.tipo &&
    t.origem !== "modelo" &&
    t.tipo !== "indeterminado" &&
    p.modelo.tipo !== t.tipo
  )
    divergencias.push(
      `O modelo local sugeriu “${p.modelo.tipo}”; prevaleceu a evidência do texto (${t.tipo}).`,
    );
  const f: FornecedorEncontrado = {
    nome: p.nome,
    nomeOrigem: p.nomeOrigem,
    site: url,
    dominio: dominio(url),
    tipoFonte: "site",
    vendeOProduto: vende,
    menciona,
    contatos: { emails: v(emails(texto)), telefones: tels },
    cnpj: v(cnpjs(texto)),
    localizacao: v(locais),
    precosPublicados: precos,
    condicoesPublicadas: v(condicoes(texto)),
    naoEncontrado: [],
    divergencias,
    conteudoSuspeito: p.suspeita,
    tipo: t.tipo,
    tipoOrigem: t.origem,
    tipoEvidencias: t.evidencias.map((x) =>
      info(x, url, "verificado_na_pagina"),
    ),
    cidade: local.cidade,
    localSituacao: local.situacao,
    localEvidencia: local.evidencia,
    enderecos: v(enderecos(texto)),
    whatsapp: zap,
    semSiteProprio: !!p.diretorio,
    ...(p.diretorio ? { tipoFonte: "ficha_diretorio" as const } : {}),
    ...(correcao ? { correcao: correcao.conteudo } : {}),
  };
  aplicarCoerencia(f, i);
  preencherNaoEncontrado(f, i);
  t = aplicarSinais(
    f,
    t,
    sinaisDoTipo(i, p.nome, [
      { origem: "nome", texto: p.nome },
      { origem: "resumo do buscador", texto: `${p.titulo} ${p.resumo}` },
      { origem: p.diretorio ? "ficha do guia" : "página", texto },
    ]),
    i,
  );
  f.tipo = t.tipo;
  f.tipoOrigem = t.origem;
  return decidir(i, f, t, correcao, !p.diretorio);
}

/** Perfil em rede social ou ficha de empresa (mapa/guia): só título e resumo do buscador. */
export function avaliarFicha(p: {
  i: Interpretacao;
  url: string;
  titulo: string;
  resumo: string;
  nome: string;
  categoria:
    | "perfil_social"
    | "ficha_empresa"
    | "ficha_diretorio"
    | "local_empresa"
    | "site_nao_lido";
  experiencias: ExperienciaAprovada[];
  /** Dados estruturados do bloco de resultados locais (categoria, endereço, telefone, site). */
  local?: {
    categoria: string | null;
    endereco: string | null;
    telefone: string | null;
    site: string | null;
  };
}): Avaliacao {
  const { i, url } = p;
  const extras = [i.produto, ...i.localizacoes.map((l) => l.nome)];
  const tudo = `${p.titulo} ${p.resumo} ${url.replace(/[-_/]/g, " ")}`;
  const menciona = mencionaProduto(tudo, i.produto);
  // A categoria do mapa ("Loja de peças…", "Distribuidora de…") é classificação de TERCEIRO (Google):
  // é indício de conteúdo, nunca identidade — sozinha não comprova a atividade (ex.: atacado) nem
  // permite a confirmação por terceiros, que exige o tipo no próprio nome da empresa.
  const categoriaLocal = p.local?.categoria ?? "";
  let t = classificarTipo({
    identidade: `${p.nome} ${p.titulo} ${url.replace(/[-_/]/g, " ")}`,
    conteudo: `${p.resumo} ${categoriaLocal}`,
  });
  if (t.tipo === "indeterminado" && /^\s*loja\b/i.test(categoriaLocal))
    t = {
      tipo: "varejista",
      origem: "conteudo",
      evidencias: [
        {
          valor: categoriaLocal,
          trecho: `categoria no mapa: ${categoriaLocal}`,
        },
      ],
      pontos: t.pontos,
    };
  const correcao = correcaoPara(
    p.experiencias,
    { dominio: dominio(url), nome: p.nome },
    extras,
  );
  t = aplicarCorrecao(t, correcao);
  const b = (a: Achado[]) => a.map((x) => info(x, url, "trecho_do_buscador"));
  const zap = b(whatsapps(p.resumo));
  const local = verificarLocal({
    pedidas: i.localizacoes,
    locaisPublicados: localizacoes(p.resumo)
      .map((x) => x.valor)
      .filter((x) => !x.startsWith("CEP")),
    texto: `${p.titulo} ${p.resumo}`,
    url,
  });
  const f: FornecedorEncontrado = {
    nome: p.nome,
    nomeOrigem: "titulo",
    site: url,
    dominio: dominio(url),
    tipoFonte: p.categoria,
    vendeOProduto:
      menciona || mencionaProduto(categoriaLocal, i.produto)
        ? "sim"
        : "incerto",
    menciona,
    contatos: {
      emails: b(emails(p.resumo)),
      telefones: b(telefones(p.resumo)).filter(
        (x) => !zap.some((z) => z.valor === x.valor),
      ),
    },
    cnpj: b(cnpjs(p.resumo)),
    localizacao: b(localizacoes(p.resumo)),
    precosPublicados: [],
    condicoesPublicadas: [],
    naoEncontrado: [],
    divergencias: [],
    conteudoSuspeito: false,
    tipo: t.tipo,
    tipoOrigem: t.origem,
    tipoEvidencias: t.evidencias.map((x) => info(x, url, "trecho_do_buscador")),
    cidade: local.cidade,
    localSituacao: local.situacao,
    localEvidencia: local.evidencia,
    enderecos: b(enderecos(p.resumo)),
    whatsapp: zap,
    semSiteProprio: p.categoria !== "site_nao_lido" && !p.local?.site,
    ...(correcao ? { correcao: correcao.conteudo } : {}),
  };
  if (
    p.local?.telefone &&
    !f.contatos.telefones.some((x) => x.valor === p.local!.telefone)
  )
    f.contatos.telefones.unshift(
      info(
        {
          valor: p.local.telefone,
          trecho: `resultado local: ${p.local.telefone}`,
        },
        url,
        "trecho_do_buscador",
      ),
    );
  if (p.local?.endereco && !(f.enderecos ?? []).length)
    f.enderecos = [
      info(
        {
          valor: p.local.endereco,
          trecho: `resultado local: ${p.local.endereco}`,
        },
        url,
        "trecho_do_buscador",
      ),
    ];
  if (p.local?.site) f.site = p.local.site;
  if (p.local?.endereco && f.localSituacao !== "confirmada") {
    const l = verificarLocal({
      pedidas: i.localizacoes,
      locaisPublicados: localizacoes(p.local.endereco)
        .map((x) => x.valor)
        .filter((x) => !x.startsWith("CEP")),
      texto: p.local.endereco,
      url,
    });
    if (l.situacao === "confirmada" || l.situacao === "divergente") {
      f.cidade = l.cidade;
      f.localSituacao = l.situacao;
      f.localEvidencia = l.evidencia;
    }
  }
  t = aplicarSinais(
    f,
    t,
    sinaisDoTipo(i, p.nome, [
      { origem: "nome", texto: p.nome },
      { origem: "categoria do mapa", texto: categoriaLocal },
      {
        origem: "resumo do buscador",
        texto: `${p.titulo} ${p.resumo}`
          .split(categoriaLocal || "\u0000")
          .join(" "),
      },
    ]),
    i,
  );
  f.tipo = t.tipo;
  f.tipoOrigem = t.origem;
  if (categoriaLocal && t.origem === "conteudo" && t.tipo !== "indeterminado")
    f.divergencias.push(
      `Tipo indicado só pela categoria do mapa (“${categoriaLocal}”): classificação de terceiro, não comprova a atividade.`,
    );
  aplicarCoerencia(f, i);
  preencherNaoEncontrado(f, i);
  return decidir(i, f, t, correcao, false);
}

/**
 * Empresa do mapa cujo site próprio foi lido: telefone e endereço informados pelo mapa completam o que
 * a página não publicou (sempre como trecho do buscador, nunca como verificado na página).
 */
export function complementarComMapa(
  f: FornecedorEncontrado,
  local: { telefone: string | null; endereco: string | null },
  fonte: string,
) {
  const d = (s: string) => s.replace(/\D/g, "");
  if (
    local.telefone &&
    ![...f.contatos.telefones, ...(f.whatsapp ?? [])].some(
      (t) => d(t.valor) === d(local.telefone!),
    )
  )
    f.contatos.telefones.push(
      info(
        { valor: local.telefone, trecho: `mapa: ${local.telefone}` },
        fonte,
        "trecho_do_buscador",
      ),
    );
  if (local.endereco && !(f.enderecos ?? []).length)
    f.enderecos = [
      info(
        { valor: local.endereco, trecho: `mapa: ${local.endereco}` },
        fonte,
        "trecho_do_buscador",
      ),
    ];
  f.naoEncontrado = f.naoEncontrado.filter(
    (x) =>
      !(x === "telefone comercial" && f.contatos.telefones.length) &&
      !(x === "endereço" && f.enderecos?.length),
  );
}

// ---------------------------------------------------------------------------------------------------
// Consolidação: duplicidades e fontes contraditórias.

function chaves(
  f: {
    nome: string;
    dominio?: string;
    site?: string;
    url?: string;
    cnpj?: Informacao[];
    contatos?: FornecedorEncontrado["contatos"];
    tipoFonte?: FornecedorEncontrado["tipoFonte"];
  },
  extras: string[],
) {
  const k: string[] = [];
  const endereco = f.site ?? f.url ?? "";
  const d = f.dominio ?? dominio(endereco);
  // Domínios de redes, mapas e diretórios são compartilhados por muitas empresas: não identificam
  // ninguém (unir por eles misturaria empresas diferentes do mesmo guia).
  const compartilhado =
    /(instagram|facebook|waze|google|linkedin|tiktok|youtube|econodata|datastone|apontador|guiamais|telelistas)\./.test(
      d,
    ) ||
    formaDeDiretorio(endereco, "") !== null ||
    f.tipoFonte === "ficha_diretorio" ||
    f.tipoFonte === "local_empresa";
  if (!compartilhado) k.push(`dominio:${d}`);
  const n = nucleoDoNome(f.nome, extras);
  if (n.length >= 3) k.push(`nome:${n}`);
  for (const c of f.cnpj ?? []) k.push(`cnpj:${c.valor}`);
  for (const t of f.contatos?.telefones ?? []) k.push(`tel:${t.valor}`);
  return k;
}

const peso = (f: FornecedorEncontrado) =>
  (f.situacao === "confirmado" ? 2 : 1) + (f.semSiteProprio ? 0 : 1);

function unir(
  a: FornecedorEncontrado,
  b: FornecedorEncontrado,
): FornecedorEncontrado {
  const [p, s] = peso(a) >= peso(b) ? [a, b] : [b, a];
  const junta = (x: Informacao[] = [], y: Informacao[] = []) => {
    const r = [...x];
    for (const i of y) if (!r.some((z) => z.valor === i.valor)) r.push(i);
    return r.slice(0, 4);
  };
  return {
    ...p,
    contatos: {
      emails: junta(p.contatos.emails, s.contatos.emails),
      telefones: junta(p.contatos.telefones, s.contatos.telefones),
    },
    whatsapp: junta(p.whatsapp, s.whatsapp),
    enderecos: junta(p.enderecos, s.enderecos),
    cnpj: junta(p.cnpj, s.cnpj),
    cidade:
      p.localSituacao === "confirmada" ||
      !s.cidade ||
      s.localSituacao !== "confirmada"
        ? (p.cidade ?? s.cidade)
        : s.cidade,
    localSituacao:
      p.localSituacao === "confirmada" || s.localSituacao === "confirmada"
        ? "confirmada"
        : p.localSituacao,
    outrasFontes: [
      ...new Set([
        ...(p.outrasFontes ?? []),
        s.site,
        ...(s.outrasFontes ?? []),
      ]),
    ].filter((u) => u !== p.site),
    divergencias: [...p.divergencias, ...s.divergencias],
  };
}

/**
 * Une duplicidades entre os aceitos (mesmo domínio, nome, CNPJ ou telefone) e aponta fontes
 * contraditórias: empresa aceita por uma fonte e descartada por outra (tipo) perde a confirmação.
 */
export function consolidar(
  aceitos: FornecedorEncontrado[],
  descartados: Descartado[],
  i: Interpretacao,
): {
  fornecedores: FornecedorEncontrado[];
  descartados: Descartado[];
  duplicidades: number;
} {
  const extras = [i.produto, ...i.localizacoes.map((l) => l.nome)];
  const grupos: FornecedorEncontrado[] = [];
  let duplicidades = 0;
  for (const f of aceitos) {
    const k = chaves(f, extras);
    const idx = grupos.findIndex((g) =>
      chaves(g, extras).some((x) => k.includes(x)),
    );
    if (idx >= 0) {
      grupos[idx] = unir(grupos[idx]!, f);
      duplicidades++;
    } else grupos.push(f);
  }
  const restantes: Descartado[] = [];
  for (const d of descartados) {
    const k = chaves(d, extras);
    const g = grupos.find((x) => chaves(x, extras).some((y) => k.includes(y)));
    if (!g) {
      if (!restantes.some((r) => chaves(r, extras).some((y) => k.includes(y))))
        restantes.push(d);
      continue;
    }
    g.divergencias.push(
      `Fontes contraditórias: ${d.url} indica que ${d.motivo}.`,
    );
    if (g.situacao === "confirmado") {
      g.situacao = "provavel";
      g.pendencias = [
        ...(g.pendencias ?? []),
        "fontes contraditórias sobre o tipo ou a localização",
      ];
    }
  }
  const ordem = (f: FornecedorEncontrado) =>
    (f.situacao === "confirmado" ? 0 : 10) +
    (f.compatibilidade === "compativel" ? 0 : 3) +
    (f.localSituacao === "confirmada" ? 0 : 1) +
    (f.contatos.telefones.length || f.whatsapp?.length ? 0 : 1);
  grupos.sort((a, b) => ordem(a) - ordem(b));
  return { fornecedores: grupos, descartados: restantes, duplicidades };
}

/** Normaliza para comparar nomes em testes e avaliações. */
export const chaveNome = (s: string) => normalizar(s);
