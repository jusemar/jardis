import "server-only";

// Aprendizado GENERALIZADO (além de fornecedores e produtos), sobre as MESMAS estruturas oficiais
// (entidades, relações, fatos com histórico, proveniência, auditoria, projeção no Obsidian):
//   - serviços, contratos e valores recorrentes de qualquer empresa (cliente, prestador, valor,
//     periodicidade, vencimento, natureza) — o modelo propõe nomes e valores; PAPÉIS e EMPRESA são do código;
//   - orientações duradouras (preferências de comunicação, regras, procedimentos) — sem modelo;
//   - conhecimento geral (afirmações sobre as empresas) — sem modelo, a frase do proprietário inteira;
//   - correções em linguagem natural (empresa errada, valor errado, invalidação) — só com alvo inequívoco.
// Nada vem das respostas do modelo: tudo é ancorado na mensagem do usuário.
import { and, eq, inArray, sql } from "drizzle-orm";

import type { TransacaoJardis } from "@/db/connection";
import { entidadeApelidos, entidades, fatos, relacoes } from "@/db/schema";
import type { ValorFato } from "@/db/tables/conhecimento";

import { ECOSSISTEMA } from "../constants/ecossistema";
import { ATRIBUTOS, type TipoEntidade } from "../constants/tipos";
import type {
  PropostaServico,
  Proveniencia,
  ResultadoAprendizado,
  ResultadoFato,
} from "../types/conhecimento";
import { contextosMencionados, ehSobreOProprietario } from "./interpretar";
import {
  garantirEntidade,
  garantirRelacao,
  invalidarEntidade,
  registrarFato,
  renomearEntidade,
} from "./registrar";
import { type EntidadeResumo, resolverEntidade } from "./resolver";
import {
  ngramas,
  nomeAncorado,
  nomeLimpo,
  normalizar,
  numeroAncorado,
  tokenizar,
} from "./texto";
import { formatarValor } from "./validar";

export type Ctx = { id: string; slug: string; nome: string };

type Base = {
  tx: TransacaoJardis;
  contextosRegistro: Ctx[];
  prov: Proveniencia;
  resultado: ResultadoAprendizado;
  tocadas: Set<string>;
};

/** Entidades e fatos da ÚLTIMA resposta (alvo de "essa informação", "esse valor"…). */
export type Anteriores = {
  registradas: string[];
  fatos: string[];
  consultadas: string[];
};

const NATUREZA = {
  receita: "receita prevista (valor contratado, a receber)",
  despesa: "despesa prevista (valor contratado, a pagar)",
};

const lista = (nomes: string[], conjuncao: "ou" | "e" = "ou") =>
  nomes.length <= 1
    ? (nomes[0] ?? "")
    : `${nomes.slice(0, -1).join(", ")} ${conjuncao} ${nomes[nomes.length - 1]}`;

function apelidosDe(c: Ctx) {
  return ECOSSISTEMA[c.slug]?.apelidos ?? [normalizar(c.nome)];
}
const alternativa = (c: Ctx) =>
  apelidosDe(c)
    .map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");

/** Papel de uma empresa do ecossistema na frase, pelos VERBOS (o 2B trocava os papéis). */
export function papelDaEmpresa(
  texto: string,
  c: Ctx,
): "prestador" | "cliente" | null {
  const n = normalizar(texto);
  const A = `(?:${alternativa(c)})`;
  if (new RegExp(`\\b(despesa|custo|gasto)s? (da|do|de) ${A}\\b`).test(n))
    return "cliente";
  if (new RegExp(`\\b(receita|faturamento)s? (da|do|de) ${A}\\b`).test(n))
    return "prestador";
  if (
    new RegExp(
      `\\b${A} (paga|pagam|pagamos|contrata|contratou|assina|gasta|usa|utiliza)\\b`,
    ).test(n) ||
    new RegExp(`\\b(pago|pagos|paga|contratad[oa]s?) (pela|pelo) ${A}\\b`).test(
      n,
    )
  )
    return "cliente";
  if (
    new RegExp(
      `\\b${A} (cobra|cobram|recebe|fatura|presta|prestou|oferece|vende)\\b`,
    ).test(n) ||
    new RegExp(`\\b(paga|pagam|pagar|pagando)\\b.*\\b(a|ao|para) ${A}\\b`).test(
      n,
    ) ||
    new RegExp(
      `\\b(prestad[oa]s?|cobrad[oa]s?|oferecid[oa]s?) (pela|pelo) ${A}\\b`,
    ).test(n)
  )
    return "prestador";
  return null;
}

/** Natureza dita explicitamente ("é uma despesa", "receita da Vincis"). */
function naturezaExplicita(texto: string): "receita" | "despesa" | null {
  const n = normalizar(texto);
  const receita = /\b(receita|faturamento|a receber)\b/.test(n);
  const despesa = /\b(despesa|custo|gasto|a pagar)\b/.test(n);
  if (/\bnao e (uma )?despesa\b/.test(n)) return "receita";
  if (/\bnao e (uma )?receita\b/.test(n)) return "despesa";
  return receita && !despesa
    ? "receita"
    : despesa && !receita
      ? "despesa"
      : null;
}

function periodicidadeDoTexto(texto: string) {
  const n = normalizar(texto);
  if (
    /\b(mensal|mensais|mensalidade|mensalidades|por mes|ao mes|todo mes|cada mes)\b/.test(
      n,
    )
  )
    return "mensal";
  if (/\b(anual|anuais|por ano|ao ano|anuidade)\b/.test(n)) return "anual";
  if (/\b(semanal|semanais|por semana)\b/.test(n)) return "semanal";
  if (/\b(trimestral|trimestrais|por trimestre)\b/.test(n)) return "trimestral";
  return null;
}

/** Dia de vencimento citado ("vence todo dia 15", "vencimento no dia 10"). */
function vencimentoDoTexto(texto: string, proposto: number | null) {
  const n = normalizar(texto);
  const m = n.match(
    /\b(?:venc\w*|dia)\D{0,25}?\bdia (\d{1,2})\b|\bvenc\w*\D{0,12}(\d{1,2})\b/,
  );
  const dia = Number(m?.[1] ?? m?.[2] ?? proposto ?? NaN);
  if (!Number.isInteger(dia) || dia < 1 || dia > 31) return null;
  return new RegExp(`\\b${dia}\\b`).test(n) ? dia : null;
}

const NOMES_GENERICOS = new Set([
  "jardis",
  "empresa",
  "cliente",
  "clientes",
  "servico",
  "servicos",
  "prestador",
  "fornecedor",
  "mensalidade",
  "site",
  ...Object.values(ECOSSISTEMA).flatMap((p) => p.apelidos),
]);

function nomeDaParte(nome: string | null, texto: string): string | null {
  if (!nome) return null;
  const limpo = nomeLimpo(nome.replace(/^(empresa ficticia|empresa)\s+/i, ""));
  const n = normalizar(limpo);
  if (!n || n.length < 2 || NOMES_GENERICOS.has(n)) return null;
  return nomeAncorado(limpo, texto) ? limpo : null;
}

function nomeDoServico(nome: string | null, texto: string): string | null {
  if (!nome) return null;
  const limpo = nomeLimpo(
    nome
      .replace(/^(os |o |a |as )?(servi[cç]os?|servi[cç]o) d[aeo]s? /i, "")
      .replace(/\b(seu|sua|seus|suas)\s+/gi, ""),
  );
  const n = normalizar(limpo);
  if (!n || NOMES_GENERICOS.has(n)) return null;
  return nomeAncorado(limpo, texto) ? limpo : null;
}

const dinheiro = (v: number): ValorFato => ({
  tipo: "dinheiro",
  valor: Math.round(v * 100) / 100,
  moeda: "BRL",
});
const texto = (v: string): ValorFato => ({ tipo: "texto", valor: v });

async function servicosDa(
  tx: TransacaoJardis,
  entidadeId: string,
): Promise<Array<{ id: string; nome: string }>> {
  return tx
    .selectDistinct({ id: entidades.id, nome: entidades.nome })
    .from(relacoes)
    .innerJoin(entidades, eq(entidades.id, relacoes.destinoId))
    .where(
      and(
        eq(relacoes.origemId, entidadeId),
        eq(relacoes.ativa, true),
        inArray(relacoes.tipo, ["contrata", "fornece"]),
        eq(entidades.tipo, "servico"),
        eq(entidades.situacao, "ativa"),
      ),
    );
}

async function registrar(
  b: Base,
  ctx: Ctx,
  entidade: { id: string; nome: string },
  objeto: { id: string; nome: string } | undefined,
  itens: Array<[string, ValorFato, ValorFato?]>,
  tipoEntidade: TipoEntidade,
) {
  for (const [atributo, valor, anterior] of itens) {
    const r = await registrarFato(b.tx, {
      contextoId: ctx.id,
      contextoNome: ctx.nome,
      entidade,
      objeto,
      atributo,
      valor,
      anteriorDeclarado: anterior,
      prov: b.prov,
    });
    b.resultado.fatos.push({ ...r, tipoEntidade } as ResultadoFato);
  }
  b.tocadas.add(entidade.id);
  if (objeto) b.tocadas.add(objeto.id);
}

/**
 * Serviços e valores recorrentes. Empresa: a citada (com o papel decidido pelos verbos); sem empresa
 * citada, a da contraparte já conhecida (cliente/fornecedor existente). Nunca a "empresa de compras".
 */
export async function aprenderServicos(
  b: Base,
  textoMsg: string,
  propostas: PropostaServico[],
): Promise<boolean> {
  let algum = false;
  const citadas = contextosMencionados(textoMsg, b.contextosRegistro);
  for (const p of propostas) {
    const valor =
      p.valor_reais !== null && numeroAncorado(p.valor_reais, textoMsg)
        ? p.valor_reais
        : null;
    const anterior =
      p.valor_anterior_reais !== null &&
      numeroAncorado(p.valor_anterior_reais, textoMsg) &&
      p.valor_anterior_reais !== valor
        ? p.valor_anterior_reais
        : null;
    const periodicidade = periodicidadeDoTexto(textoMsg);
    const dia = vencimentoDoTexto(textoMsg, p.vencimento_dia);
    if (valor === null && dia === null && !periodicidade) continue;
    const partes = [p.prestador, p.cliente]
      .map((n) => nomeDaParte(n, textoMsg))
      .filter((n): n is string => !!n);
    const contraparteNome = [...new Set(partes)][0] ?? null;
    const servicoNome = nomeDoServico(p.servico, textoMsg);

    // 1) Empresa e papel.
    let ctx: Ctx | undefined;
    let papel: "prestador" | "cliente" | null = null;
    let contraparteExistente: EntidadeResumo | null = null;
    if (citadas.length > 1) {
      b.resultado.esclarecimentos.push({
        pergunta: `A informação cita ${lista(
          citadas.map((c) => c.nome),
          "e",
        )}. Em qual delas devo registrar e qual é o papel de cada uma? Não registrei nada ainda.`,
      });
      continue;
    }
    if (citadas.length === 1) {
      ctx = citadas[0];
      papel = papelDaEmpresa(textoMsg, ctx);
      if (!papel && servicoNome) {
        // "a contabilidade da Vincis custa…": o serviço é da área da empresa → ela presta.
        const area = ECOSSISTEMA[ctx.slug]?.dominios ?? [];
        if (area.some((d) => normalizar(servicoNome).includes(d)))
          papel = "prestador";
      }
    }
    if (contraparteNome) {
      const ids = ctx ? [ctx.id] : b.contextosRegistro.map((c) => c.id);
      for (const tipo of ["cliente", "fornecedor"] as const) {
        const r = await resolverEntidade(
          b.tx,
          { tipo, nome: contraparteNome },
          ids,
        );
        if (r.tipo === "existente") {
          contraparteExistente = r.entidade;
          break;
        }
      }
    }
    if (!ctx && contraparteExistente) {
      ctx = b.contextosRegistro.find(
        (c) => c.id === contraparteExistente!.contextoId,
      );
      papel = contraparteExistente.tipo === "cliente" ? "prestador" : "cliente";
    }
    if (!ctx) {
      b.resultado.esclarecimentos.push({
        pergunta: `De qual empresa é essa informação${contraparteNome ? ` sobre ${contraparteNome}` : ""}: ${lista(
          b.contextosRegistro.map((c) => c.nome),
        )}? Não registrei nada ainda.`,
      });
      continue;
    }
    const explicita = naturezaExplicita(textoMsg);
    if (explicita) papel = explicita === "receita" ? "prestador" : "cliente";

    // 2) Entidades: contraparte (cliente ou fornecedor) e serviço; relação contrata/fornece.
    let servico: { id: string; nome: string } | undefined;
    let contraparte: { id: string; nome: string } | undefined;
    if (contraparteNome && papel) {
      const tipo = papel === "prestador" ? "cliente" : "fornecedor";
      contraparte =
        contraparteExistente && contraparteExistente.tipo === tipo
          ? contraparteExistente
          : await garantirEntidade(b.tx, {
              contextoId: ctx.id,
              tipo,
              nome: contraparteNome,
              prov: b.prov,
            });
      if ("criada" in contraparte && contraparte.criada)
        b.resultado.entidadesNovas.push(
          `${contraparte.nome} (${tipo}, ${ctx.nome})`,
        );
    }
    if (servicoNome) {
      const r = await resolverEntidade(
        b.tx,
        { tipo: "servico", nome: servicoNome },
        [ctx.id],
      );
      servico =
        r.tipo === "existente"
          ? r.entidade
          : await garantirEntidade(b.tx, {
              contextoId: ctx.id,
              tipo: "servico",
              nome: servicoNome,
              prov: b.prov,
            });
    } else if (contraparte) {
      // "A mensalidade da Comercial Oliveira passou para…": o serviço único já ligado ao cliente.
      const ligados = await servicosDa(b.tx, contraparte.id);
      if (ligados.length === 1) servico = ligados[0];
      else if (ligados.length > 1) {
        b.resultado.esclarecimentos.push({
          pergunta: `${contraparte.nome} tem mais de um serviço (${lista(ligados.map((s) => s.nome))}). A qual deles se refere? Não registrei nada ainda.`,
        });
        continue;
      }
    }
    if (contraparte && servico)
      await garantirRelacao(b.tx, {
        contextoId: ctx.id,
        origemId: contraparte.id,
        tipo: papel === "prestador" ? "contrata" : "fornece",
        destinoId: servico.id,
        prov: b.prov,
      });
    const entidade = contraparte ?? servico;
    if (!entidade) continue;
    const objeto = contraparte ? servico : undefined;

    // 3) Fatos (histórico e conflitos pelas regras comuns).
    const itens: Array<[string, ValorFato, ValorFato?]> = [];
    if (valor !== null)
      itens.push([
        "valor",
        dinheiro(valor),
        anterior !== null ? dinheiro(anterior) : undefined,
      ]);
    if (periodicidade) itens.push(["periodicidade", texto(periodicidade)]);
    if (dia !== null) itens.push(["vencimento", texto(`todo dia ${dia}`)]);
    const natureza =
      papel === "prestador" && (contraparte || explicita)
        ? NATUREZA.receita
        : papel === "cliente"
          ? NATUREZA.despesa
          : null;
    if (natureza) itens.push(["natureza", texto(natureza)]);
    await registrar(
      b,
      ctx,
      entidade,
      objeto,
      itens,
      contraparte
        ? papel === "prestador"
          ? "cliente"
          : "fornecedor"
        : "servico",
    );
    if (!natureza && valor !== null && !contraparte)
      b.resultado.esclarecimentos.push({
        pergunta: `Esse valor é cobrado pela ${ctx.nome} de um cliente ou é uma despesa da ${ctx.nome}? Registrei sem definir a natureza.`,
      });
    algum = true;
  }
  return algum;
}

// ------------------------------------------------------------------------------------------------
// Orientações duradouras e conhecimento geral (texto do proprietário, sem modelo).
// ------------------------------------------------------------------------------------------------

const SOBRE_O_JARDIS =
  /\b(responda|responder|me responda|me avise|me fale|me mostre|me pergunte|fale|mostre|quando eu|nao (faca|repita|associe|registre|coloque|mencione|use|misture)|voce|prefiro|minha preferencia|associacao|associar)\b/;

export function limparFrase(frase: string) {
  return frase
    .replace(/^\s*(ol[áa],?\s*|oi,?\s*)?jardis[\s,:;!.-]+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function semEmpresaInicial(frase: string, citadas: Ctx[]) {
  let s = frase;
  for (const c of citadas)
    s = s.replace(
      new RegExp(
        `^(na|no|para a|para o|pela|pelo)\\s+${c.nome}\\s*,?\\s*`,
        "i",
      ),
      "",
    );
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function resumo(frase: string, max = 80) {
  const s = frase.replace(/[.!;]+$/, "");
  if (s.length <= max) return s;
  return `${s.slice(0, s.lastIndexOf(" ", max))}…`;
}

/** Entidade de mesmo tipo e contexto que trata do MESMO assunto (para atualizar, não duplicar). */
async function parecida(
  tx: TransacaoJardis,
  ctxId: string,
  tipo: TipoEntidade,
  frase: string,
  modo: "igual" | "atualizacao" = "igual",
) {
  // Nomes das empresas não contam: no mesmo contexto todas as notas citariam a empresa.
  const daEmpresa = new Set(
    Object.values(ECOSSISTEMA).flatMap((p) => p.apelidos.flatMap(tokenizar)),
  );
  const conteudo = (t: string) =>
    new Set(tokenizar(t).filter((x) => !daEmpresa.has(x)));
  const alvo = conteudo(frase);
  const candidatas = await tx
    .select({ id: entidades.id, nome: entidades.nome, valor: fatos.valorTexto })
    .from(entidades)
    .innerJoin(fatos, eq(fatos.entidadeId, entidades.id))
    .where(
      and(
        eq(entidades.contextoId, ctxId),
        eq(entidades.tipo, tipo),
        eq(entidades.situacao, "ativa"),
        sql`${fatos.validoAte} is null`,
      ),
    );
  const pontuadas = candidatas
    .map((c) => {
      const t = conteudo(c.valor);
      const inter = [...alvo].filter((x) => t.has(x)).length;
      // "igual": mesma afirmação com outras palavras (Jaccard). "atualizacao": a frase nova muda
      // parte da antiga ("a reunião interna passou para quinta") — sobreposição com o menor conjunto.
      const sim =
        modo === "igual"
          ? inter / Math.max(1, new Set([...alvo, ...t]).size)
          : inter >= 2
            ? inter / Math.max(1, Math.min(alvo.size, t.size))
            : 0;
      return { ...c, sim };
    })
    .filter((c) => c.sim >= 0.5)
    .sort((a, b) => b.sim - a.sim);
  if (!pontuadas.length) return null;
  // Dois candidatos quase empatados: não escolhe sozinho.
  const ambigua =
    pontuadas.length > 1 &&
    pontuadas[0].id !== pontuadas[1].id &&
    pontuadas[0].sim - pontuadas[1].sim < 0.1;
  return { ...pontuadas[0], ambigua, candidatas: pontuadas.slice(0, 3) };
}

/** Preferência de comunicação, correção de comportamento, regra empresarial ou procedimento. */
export async function aprenderOrientacao(b: Base, fraseOriginal: string) {
  const frase = limparFrase(fraseOriginal);
  const citadas = contextosMencionados(frase, b.contextosRegistro);
  const sobreJardis = SOBRE_O_JARDIS.test(normalizar(frase)) && !citadas.length;
  const pessoal = b.contextosRegistro.find((c) => c.slug === "pessoal");
  const ctx = sobreJardis
    ? (pessoal ??
      (b.contextosRegistro.length === 1 ? b.contextosRegistro[0] : undefined))
    : citadas.length === 1
      ? citadas[0]
      : b.contextosRegistro.length === 1
        ? b.contextosRegistro[0]
        : undefined;
  if (!ctx) {
    b.resultado.esclarecimentos.push({
      pergunta: `Essa orientação vale para qual empresa: ${lista(
        b.contextosRegistro
          .filter((c) => c.slug !== "pessoal")
          .map((c) => c.nome),
      )}? Não registrei nada ainda.`,
    });
    return;
  }
  const tipo: TipoEntidade = sobreJardis ? "aprendizado" : "procedimento";
  const conteudo = semEmpresaInicial(frase, citadas);
  const existente = await parecida(b.tx, ctx.id, tipo, conteudo);
  const ent =
    existente ??
    (await garantirEntidade(b.tx, {
      contextoId: ctx.id,
      tipo,
      nome: resumo(conteudo),
      prov: b.prov,
    }));
  await registrar(
    b,
    ctx,
    ent,
    undefined,
    [
      ["orientacao", texto(conteudo)],
      [
        "categoria",
        texto(
          sobreJardis
            ? "preferência de comunicação e comportamento"
            : "regra ou procedimento",
        ),
      ],
    ],
    tipo,
  );
}

const VERBO =
  /\s(é|são|fica|ficam|acontece|acontecem|ocorre|ocorrem|funciona|funcionam|usa|usam|utiliza|utilizam|tem|têm|possui|possuem|atende|atendem|abre|abrem|fecha|fecham|trabalha|trabalham|chama|chamam|responde|respondem|passou|mudou)\s/i;

/**
 * Nome curto do assunto quando o sujeito é identificável ("A reunião de planejamento da Netviu
 * acontece…" → "Reunião de planejamento"); sem isso, null (o nome vira o resumo da própria frase —
 * nunca um recorte arbitrário de palavras).
 */
export function assuntoDaFrase(frase: string, citadas: Ctx[]) {
  let s = semEmpresaInicial(limparFrase(frase), citadas);
  const m = s.match(VERBO);
  if (!m?.index || !/^(a|o|as|os)\s/i.test(s)) return null;
  s = s.slice(0, m.index);
  for (const c of citadas)
    s = s.replace(new RegExp(`\\s+(da|do|de|na|no)\\s+${c.nome}\\b`, "i"), "");
  s = s
    .replace(/^(a|o|as|os)\s+/i, "")
    .replace(/[,.;:]+$/, "")
    .trim();
  return s.length >= 3 && s.split(" ").length <= 6 ? nomeLimpo(s) : null;
}

/**
 * Afirmação geral (sobre uma empresa, sobre o proprietário ou sobre um assunto): entidade
 * "conhecimento" com a FRASE do proprietário — significado preservado, sem campos inventados.
 * Empresa citada → nela; primeira pessoa sem empresa → Pessoal; senão, pergunta.
 * A mesma afirmação (ou a atualização dela) atualiza a nota existente, com histórico.
 */
export async function aprenderConhecimentoGeral(
  b: Base,
  fraseOriginal: string,
  permitirPessoal = false,
  atualizacao = false,
) {
  const frase = limparFrase(fraseOriginal).replace(
    /^(anote|registre|guarde|memorize|saiba|lembre)( que)?\s*/i,
    "",
  );
  const citadas = contextosMencionados(frase, b.contextosRegistro);
  const pessoal = b.contextosRegistro.find((c) => c.slug === "pessoal");
  const daPessoa = permitirPessoal || ehSobreOProprietario(frase);
  const ctx =
    citadas.length === 1
      ? citadas[0]
      : b.contextosRegistro.length === 1
        ? b.contextosRegistro[0]
        : !citadas.length && daPessoa
          ? pessoal
          : undefined;
  if (!ctx) {
    b.resultado.esclarecimentos.push({
      pergunta: `Essa informação é de qual empresa: ${lista(
        (citadas.length
          ? citadas
          : b.contextosRegistro.filter((c) => c.slug !== "pessoal")
        ).map((c) => c.nome),
      )}${citadas.length ? "" : ", ou é pessoal"}? Não registrei nada ainda.`,
    });
    return false;
  }
  const conteudo = frase.charAt(0).toUpperCase() + frase.slice(1);
  const assunto = assuntoDaFrase(frase, citadas);
  const similar = await parecida(
    b.tx,
    ctx.id,
    "conhecimento",
    conteudo,
    atualizacao ? "atualizacao" : "igual",
  );
  if (similar?.ambigua) {
    b.resultado.esclarecimentos.push({
      pergunta: `Encontrei mais de uma informação parecida na ${ctx.nome} (${lista(
        similar.candidatas.map((c) => `“${c.nome}”`),
      )}). Qual delas devo atualizar? Não registrei nada ainda.`,
    });
    return false;
  }
  let ent: { id: string; nome: string } | undefined = similar ?? undefined;
  // Atualização pelo ASSUNTO: "A reunião de alinhamento passou para terça" → a nota que fala da
  // "reunião de alinhamento" (uma só; mais de uma → pergunta).
  if (!ent && atualizacao && assunto && assunto.split(" ").length >= 2) {
    const alvo = normalizar(assunto);
    const comAssunto = (
      await b.tx
        .select({
          id: entidades.id,
          nome: entidades.nome,
          valor: fatos.valorTexto,
        })
        .from(entidades)
        .innerJoin(fatos, eq(fatos.entidadeId, entidades.id))
        .where(
          and(
            eq(entidades.contextoId, ctx.id),
            eq(entidades.tipo, "conhecimento"),
            eq(entidades.situacao, "ativa"),
            sql`${fatos.validoAte} is null`,
          ),
        )
    ).filter((c) => normalizar(`${c.nome} ${c.valor}`).includes(alvo));
    if (comAssunto.length > 1) {
      b.resultado.esclarecimentos.push({
        pergunta: `Encontrei mais de uma informação sobre ${assunto.toLowerCase()} na ${ctx.nome} (${lista(
          comAssunto.slice(0, 3).map((c) => `“${c.nome}”`),
        )}). Qual delas devo atualizar? Não registrei nada ainda.`,
      });
      return false;
    }
    ent = comAssunto[0];
  }
  if (!ent && assunto) {
    const r = await resolverEntidade(
      b.tx,
      { tipo: "conhecimento", nome: assunto },
      [ctx.id],
    );
    if (r.tipo === "existente") ent = r.entidade;
  }
  ent ??= await garantirEntidade(b.tx, {
    contextoId: ctx.id,
    tipo: "conhecimento",
    nome: assunto ?? resumo(conteudo),
    prov: b.prov,
  });
  await registrar(
    b,
    ctx,
    ent,
    undefined,
    [["conteudo", texto(conteudo)]],
    "conhecimento",
  );
  // Nome gerado do resumo da frase antiga → acompanha a versão atual (senão o título contradiz o conteúdo).
  const ultimo = b.resultado.fatos.at(-1);
  if (
    ultimo?.acao === "atualizado" &&
    ent.nome === nomeLimpo(resumo(ultimo.anterior ?? ""))
  ) {
    const novoNome = nomeLimpo(assunto ?? resumo(conteudo));
    if (
      await renomearEntidade(
        b.tx,
        {
          id: ent.id,
          contextoId: ctx.id,
          tipo: "conhecimento",
          nome: ent.nome,
        },
        novoNome,
        b.prov,
      )
    )
      ultimo.entidade = novoNome;
  }

  return true;
}

// ------------------------------------------------------------------------------------------------
// Correções em linguagem natural.
// ------------------------------------------------------------------------------------------------

const EMPRESA_ERRADA =
  /\b(empresa errada|lugar errado|registrou errado|pertence (a|ao|as|aos)|nao (e|sao) (da|do|de)|e da|sao da|mova|transfira|passe para)\b/;
const INVALIDA =
  /\b(nao e mais valid\w*|deixou de valer|nao vale mais|desconsidere|nao existe mais|esqueca (essa|esse|isso))\b/;
const VALOR_ERRADO_SEM_NOVO = /\b(esta|estao) (incorret\w*|errad\w*)\b/;

/** Entidades citadas pelo nome (qualquer tipo) entre os contextos autorizados. */
async function citadasPeloNome(
  tx: TransacaoJardis,
  frase: string,
  ids: string[],
) {
  const grams = ngramas(frase, 6).filter((g) => g.length >= 3);
  if (!grams.length) return [];
  return tx
    .selectDistinct({
      id: entidades.id,
      contextoId: entidades.contextoId,
      tipo: entidades.tipo,
      nome: entidades.nome,
      chave: entidades.chave,
    })
    .from(entidadeApelidos)
    .innerJoin(entidades, eq(entidades.id, entidadeApelidos.entidadeId))
    .where(
      and(
        inArray(entidadeApelidos.contextoId, ids),
        inArray(entidadeApelidos.apelidoNormalizado, grams),
        eq(entidades.situacao, "ativa"),
      ),
    );
}

async function entidadesPorId(tx: TransacaoJardis, idsEnt: string[]) {
  if (!idsEnt.length) return [];
  return tx
    .select({
      id: entidades.id,
      contextoId: entidades.contextoId,
      tipo: entidades.tipo,
      nome: entidades.nome,
      chave: entidades.chave,
    })
    .from(entidades)
    .where(and(inArray(entidades.id, idsEnt), eq(entidades.situacao, "ativa")));
}

/** Novo valor dito na correção, por atributo (determinístico). */
function valorCorrigido(frase: string): Array<[string, ValorFato]> {
  const n = normalizar(frase.replace(/R\$/gi, " rs "));
  const saida: Array<[string, ValorFato]> = [];
  const dia = n.match(/\bvenc\w*\D{0,30}\bdia (\d{1,2})\b/);
  if (dia) saida.push(["vencimento", texto(`todo dia ${Number(dia[1])}`)]);
  const reais = frase.match(/R\$\s*([\d.]+(?:,\d{1,2})?)/i);
  if (reais) {
    const v = Number(reais[1].replace(/\./g, "").replace(",", "."));
    if (Number.isFinite(v) && v > 0) {
      saida.push(["valor", dinheiro(v)]);
      saida.push(["preco", dinheiro(v)]);
    }
  }
  const nat = naturezaExplicita(frase);
  if (nat && /\b(nao e|e (uma )?(receita|despesa))\b/.test(n))
    saida.push(["natureza", texto(NATUREZA[nat])]);
  return saida;
}

/**
 * Aplica as correções da mensagem. Alvo: as entidades citadas pelo nome; sem nome, as da ÚLTIMA
 * resposta ("essa informação", "esse valor"). Mais de um alvo possível → pergunta, sem alterar nada.
 * Devolve as frases tratadas (as demais seguem para o aprendizado normal).
 */
export async function aplicarCorrecoes(
  b: Base,
  frases: string[],
  anteriores: Anteriores | undefined,
): Promise<Set<string>> {
  const tratadas = new Set<string>();
  const ids = b.contextosRegistro.map((c) => c.id);
  const nomesCtx = new Map(b.contextosRegistro.map((c) => [c.id, c.nome]));
  b.resultado.correcoes ??= [];
  for (const frase of frases) {
    const n = normalizar(frase);
    const porNome = (await citadasPeloNome(b.tx, frase, ids)).filter(
      (e) =>
        !Object.values(ECOSSISTEMA).some((p) =>
          p.apelidos.includes(normalizar(e.nome)),
        ),
    );
    const daUltima = await entidadesPorId(
      b.tx,
      anteriores?.registradas.length
        ? anteriores.registradas
        : (anteriores?.consultadas ?? []),
    );
    const alvos = porNome.length ? porNome : daUltima;
    const citadas = contextosMencionados(frase, b.contextosRegistro);

    // 1) Empresa errada → invalida o registro errado e recria na empresa certa.
    if (EMPRESA_ERRADA.test(n) && citadas.length === 1) {
      tratadas.add(frase);
      const destino = citadas[0];
      const erradas = alvos.filter((a) => a.contextoId !== destino.id);
      if (erradas.length !== 1) {
        b.resultado.esclarecimentos.push({
          pergunta: erradas.length
            ? `Qual registro devo passar para a ${destino.nome}: ${lista(erradas.map((e) => `${e.nome} (${nomesCtx.get(e.contextoId)})`))}? Não alterei nada.`
            : `Não identifiquei com segurança qual registro está na empresa errada. Pode dizer o nome dele? Não alterei nada.`,
        });
        continue;
      }
      const errada = erradas[0];
      const atuais = await b.tx
        .select()
        .from(fatos)
        .where(
          and(eq(fatos.entidadeId, errada.id), sql`${fatos.validoAte} is null`),
        );
      const origem = nomesCtx.get(errada.contextoId);
      await invalidarEntidade(
        b.tx,
        errada,
        `registrado na empresa errada (${origem}); pertence à ${destino.nome} — correção do proprietário`,
        b.prov,
      );
      // Objetos criados pelo mesmo engano (ex.: o produto do fornecedor errado) e sem outros vínculos
      // ativos também são invalidados; os demais ficam.
      const objetos = await entidadesPorId(b.tx, [
        ...new Set(
          atuais.map((f) => f.objetoId).filter((x): x is string => !!x),
        ),
      ]);
      for (const o of objetos) {
        if (o.contextoId !== errada.contextoId) continue;
        const [{ n: outros }] = await b.tx
          .select({ n: sql<number>`count(*)::int` })
          .from(relacoes)
          .where(
            and(
              eq(relacoes.ativa, true),
              sql`(${relacoes.origemId} = ${o.id} or ${relacoes.destinoId} = ${o.id})`,
            ),
          );
        const [{ n: fatosDeOutros }] = await b.tx
          .select({ n: sql<number>`count(*)::int` })
          .from(fatos)
          .where(
            and(
              sql`${fatos.validoAte} is null`,
              sql`(${fatos.entidadeId} = ${o.id} or ${fatos.objetoId} = ${o.id})`,
            ),
          );
        if (!outros && !fatosDeOutros)
          await invalidarEntidade(
            b.tx,
            o,
            `criado junto com um registro na empresa errada (${origem}) — correção do proprietário`,
            b.prov,
          );
      }
      // A própria mensagem traz os dados certos? Então o aprendizado normal registra na empresa certa.
      const trazDados = /R\$|\d/.test(frases.join(" "));
      if (!trazDados && atuais.length) {
        const nova = await garantirEntidade(b.tx, {
          contextoId: destino.id,
          tipo: errada.tipo,
          nome: errada.nome,
          prov: b.prov,
        });
        const porObjeto = new Map<string | null, typeof atuais>();
        for (const f of atuais)
          porObjeto.set(f.objetoId, [...(porObjeto.get(f.objetoId) ?? []), f]);
        for (const [objetoId, grupo] of porObjeto) {
          const o = objetos.find((x) => x.id === objetoId);
          const novoObjeto = o
            ? await garantirEntidade(b.tx, {
                contextoId: destino.id,
                tipo: o.tipo,
                nome: o.nome,
                prov: b.prov,
              })
            : undefined;
          if (novoObjeto)
            await garantirRelacao(b.tx, {
              contextoId: destino.id,
              origemId: nova.id,
              tipo: errada.tipo === "cliente" ? "contrata" : "fornece",
              destinoId: novoObjeto.id,
              prov: b.prov,
            });
          await registrar(
            b,
            destino,
            nova,
            novoObjeto,
            grupo.map((f) => [f.atributo, f.valor] as [string, ValorFato]),
            errada.tipo,
          );
        }
      }
      b.resultado.correcoes.push(
        `Corrigi a empresa: “${errada.nome}” estava na ${origem} por engano. Invalidei esse registro (o erro fica no histórico)${trazDados ? "" : ` e o registrei na ${destino.nome}`}.`,
      );
      b.tocadas.add(errada.id);
      continue;
    }

    // 2) Invalidação ("essa informação não é mais válida").
    if (INVALIDA.test(n)) {
      tratadas.add(frase);
      const fatosAlvo = porNome.length
        ? (
            await b.tx
              .select({ id: fatos.id })
              .from(fatos)
              .where(
                and(
                  inArray(
                    fatos.entidadeId,
                    porNome.map((e) => e.id),
                  ),
                  sql`${fatos.validoAte} is null`,
                ),
              )
          ).map((f) => f.id)
        : (anteriores?.fatos ?? []);
      if (!fatosAlvo.length) {
        b.resultado.esclarecimentos.push({
          pergunta:
            "Qual informação não vale mais? Diga o nome do registro. Não alterei nada.",
        });
        continue;
      }
      const { encerrarFato } = await import("./registrar");
      for (const id of fatosAlvo)
        await encerrarFato(
          b.tx,
          id,
          "deixou de valer — informado pelo proprietário",
          b.prov,
        );
      b.resultado.correcoes.push(
        `Encerrei ${fatosAlvo.length === 1 ? "essa informação" : `${fatosAlvo.length} informações`}; ela deixa de valer nas consultas e fica no histórico.`,
      );
      continue;
    }

    // 3) Valor/atributo corrigido ("o vencimento correto é dia 20", "não é despesa, é receita").
    const novos = valorCorrigido(frase);
    const temNomeOuDados = porNome.length > 0;
    if (!novos.length) {
      if (VALOR_ERRADO_SEM_NOVO.test(n)) {
        tratadas.add(frase);
        b.resultado.esclarecimentos.push({
          pergunta: "Qual é o valor correto? Não alterei nada.",
        });
      }
      continue;
    }
    if (temNomeOuDados && !/\b(correto|correta|certo|certa|nao e)\b/.test(n))
      continue;
    const alvoIds = alvos.map((a) => a.id);
    if (!alvoIds.length) continue;
    const candidatos = await b.tx
      .select()
      .from(fatos)
      .where(
        and(
          inArray(fatos.entidadeId, alvoIds),
          inArray(
            fatos.atributo,
            novos.map(([a]) => a),
          ),
          sql`${fatos.validoAte} is null`,
        ),
      );
    // Um fato atual por atributo citado; mais de um → pergunta.
    const porAtributo = new Map<string, typeof candidatos>();
    for (const f of candidatos)
      porAtributo.set(f.atributo, [...(porAtributo.get(f.atributo) ?? []), f]);
    if (!porAtributo.size) continue;
    tratadas.add(frase);
    for (const [atributo, valor] of novos) {
      const lista_ = porAtributo.get(atributo);
      if (!lista_) continue;
      if (lista_.length > 1) {
        b.resultado.esclarecimentos.push({
          pergunta: `Encontrei mais de um registro de ${(ATRIBUTOS[atributo]?.rotulo ?? atributo).toLowerCase()}. A qual deles a correção se refere? Não alterei nada.`,
        });
        continue;
      }
      const f = lista_[0];
      const [ent] = await entidadesPorId(b.tx, [f.entidadeId]);
      const [obj] = f.objetoId ? await entidadesPorId(b.tx, [f.objetoId]) : [];
      const ctx = b.contextosRegistro.find((c) => c.id === f.contextoId);
      if (!ent || !ctx) continue;
      await registrar(b, ctx, ent, obj, [[atributo, valor]], ent.tipo);
      const ultimo = b.resultado.fatos.at(-1);
      if (ultimo && ultimo.acao === "inalterado")
        b.resultado.correcoes.push(
          `${ultimo.atributo} já estava registrado como ${formatarValor(valor)}.`,
        );
    }
  }
  return tratadas;
}
