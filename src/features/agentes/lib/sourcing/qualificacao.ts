// Qualificação básica de candidatos (ficha 1.0.0): decide, com evidência, se cada empresa é um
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
  if (f.semSiteProprio)
    pendencias.push("sem site próprio lido (evidência só do buscador)");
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
  f.situacao = podeConfirmar && !pendencias.length ? "confirmado" : "provavel";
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
}): Avaliacao {
  const { i, url, texto } = p;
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
    semSiteProprio: false,
    ...(correcao ? { correcao: correcao.conteudo } : {}),
  };
  preencherNaoEncontrado(f, i);
  return decidir(i, f, t, correcao, true);
}

/** Perfil em rede social ou ficha de empresa (mapa/guia): só título e resumo do buscador. */
export function avaliarFicha(p: {
  i: Interpretacao;
  url: string;
  titulo: string;
  resumo: string;
  nome: string;
  categoria: "perfil_social" | "ficha_empresa";
  experiencias: ExperienciaAprovada[];
}): Avaliacao {
  const { i, url } = p;
  const extras = [i.produto, ...i.localizacoes.map((l) => l.nome)];
  const tudo = `${p.titulo} ${p.resumo} ${url.replace(/[-_/]/g, " ")}`;
  const menciona = mencionaProduto(tudo, i.produto);
  let t = classificarTipo({
    identidade: `${p.nome} ${p.titulo} ${url.replace(/[-_/]/g, " ")}`,
    conteudo: p.resumo,
  });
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
    vendeOProduto: menciona ? "sim" : "incerto",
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
    semSiteProprio: true,
    ...(correcao ? { correcao: correcao.conteudo } : {}),
  };
  preencherNaoEncontrado(f, i);
  return decidir(i, f, t, correcao, false);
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
  },
  extras: string[],
) {
  const k: string[] = [];
  const d = f.dominio ?? dominio(f.site ?? f.url ?? "");
  // Domínios de redes/fichas são compartilhados por muitas empresas: não identificam ninguém.
  if (
    !/(instagram|facebook|waze|google|linkedin|tiktok|youtube|econodata|datastone|apontador|guiamais|telelistas)\./.test(
      d,
    )
  )
    k.push(`dominio:${d}`);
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
