import "server-only";

// Aprendizado CONTROLADO a partir de uma mensagem do usuário (nunca de respostas do modelo):
//   portões determinísticos (permissão, credencial, pergunta, hipótese, sinais comerciais)
//   → extrator (modelo PROPÕE, em JSON validado) → validação com ancoragem no texto
//   → contexto correto (citado, entidade existente ou regra de domínio; senão pergunta)
//   → resolução de entidade (sem duplicar) → registro com histórico/conflitos → reindexação.
import { and, eq, inArray } from "drizzle-orm";

import { comEscopo, type TransacaoJardis } from "@/db/connection";
import { entidadeApelidos, entidades } from "@/db/schema";
import type { EscopoConversa } from "@/features/contextos/lib/exigir-escopo-conversa";
import { escopoBanco } from "@/features/contextos/lib/exigir-escopo-conversa";

import { ECOSSISTEMA } from "../constants/ecossistema";
import type { Confirmacao } from "../constants/tipos";
import type {
  ExtratorConhecimento,
  FatoProposto,
  PropostaRegistro,
  PropostaServico,
  Proveniencia,
  ResultadoAprendizado,
} from "../types/conhecimento";
import {
  type Anteriores,
  aplicarCorrecoes,
  aprenderConhecimentoGeral,
  aprenderOrientacao,
  aprenderServicos,
} from "./aprendizado-geral";
import { reindexarEntidades, vizinhosDe } from "./indexar";
import {
  analisarIntencao,
  classificarCerteza,
  contextosMencionados,
  contextosParaTipo,
  dominiosDaMensagem,
  type Intencao,
  INTENCOES_QUE_APRENDEM,
  SINAIS_FORNECIMENTO,
  SINAIS_SERVICO,
  temSinaisDeConhecimento,
} from "./interpretar";
import { garantirEntidade, garantirRelacao, registrarFato } from "./registrar";
import {
  desempatarPorProduto,
  type EntidadeResumo,
  produtosDoFornecedor,
  resolverEntidade,
} from "./resolver";
import { contemCredencial } from "./segredos";
import { ngramas, normalizar, tokenizar } from "./texto";
import { contatosNoTexto, validarPropostas } from "./validar";

type ContextoEscopo = EscopoConversa["contextos"][number];

function vazio(
  motivo?: ResultadoAprendizado["motivoNaoAvaliado"],
): ResultadoAprendizado {
  return {
    avaliado: !motivo,
    fatos: [],
    entidadesNovas: [],
    esclarecimentos: [],
    rejeitados: [],
    entidadeIds: [],
    motivoNaoAvaliado: motivo,
  };
}

/** Fornecedor conhecido citado literalmente (para ligar e-mail/telefone sem o modelo). */
async function fornecedorCitado(
  tx: TransacaoJardis,
  texto: string,
  contextoIds: string[],
) {
  const grams = ngramas(texto, 6).filter((g) => g.length >= 3);
  if (!grams.length) return null;
  const achados = await tx
    .selectDistinct({ nome: entidades.nome })
    .from(entidadeApelidos)
    .innerJoin(entidades, eq(entidades.id, entidadeApelidos.entidadeId))
    .where(
      and(
        inArray(entidadeApelidos.contextoId, contextoIds),
        inArray(entidadeApelidos.apelidoNormalizado, grams),
        eq(entidades.tipo, "fornecedor"),
        eq(entidades.situacao, "ativa"),
      ),
    );
  return achados.length === 1 ? achados[0].nome : null;
}

/** Contatos achados por regra no texto e que o modelo não devolveu: entram como proposta ancorada. */
function completarContatos(
  propostas: PropostaRegistro[],
  texto: string,
  fornecedorConhecido: string | null,
) {
  const { emails, telefones } = contatosNoTexto(texto);
  if (!emails.length && !telefones.length) return propostas;
  const fornecedores = [
    ...new Set(propostas.map((p) => p.fornecedor).filter(Boolean)),
  ] as string[];
  const nome =
    fornecedores.length === 1
      ? fornecedores[0]
      : fornecedores.length === 0
        ? fornecedorConhecido
        : null;
  if (!nome) return propostas;
  const ja = (campo: "email" | "telefone") => propostas.some((p) => p[campo]);
  const extra: PropostaRegistro = {
    fornecedor: nome,
    produto: null,
    preco_reais: null,
    preco_anterior_reais: null,
    pedido_minimo_unidades: null,
    prazo_entrega_dias: null,
    prazo_dias_uteis: null,
    condicao_pagamento: null,
    disponibilidade: null,
    telefone: !ja("telefone") ? (telefones[0] ?? null) : null,
    email: !ja("email") ? (emails[0] ?? null) : null,
  };
  return extra.telefone || extra.email ? [...propostas, extra] : propostas;
}

function confirmacaoDe(
  texto: string,
  papel: EscopoConversa["papel"],
): Confirmacao | null {
  const certeza = classificarCerteza(texto);
  if (certeza === "hipotese") return null;
  if (certeza === "terceiro") return "terceiro";
  if (certeza === "nao_confirmado") return "nao_confirmado";
  return papel === "proprietario"
    ? "fornecido_proprietario"
    : "fornecido_usuario";
}

const MOTIVO_DA_INTENCAO: Record<
  Intencao,
  NonNullable<ResultadoAprendizado["motivoNaoAvaliado"]>
> = {
  consulta: "pergunta",
  hipotetica: "hipotese",
  planejamento: "planejamento",
  execucao: "execucao",
  autorizacao: "autorizacao",
  conversa: "sem_sinais",
  registro: "sem_sinais",
  atualizacao: "sem_sinais",
  correcao: "sem_sinais",
  orientacao: "sem_sinais",
};

const lista = (nomes: string[], conjuncao: "ou" | "e" = "ou") =>
  nomes.length <= 1
    ? (nomes[0] ?? "")
    : `${nomes.slice(0, -1).join(", ")} ${conjuncao} ${nomes[nomes.length - 1]}`;

export async function aprenderDaMensagem(p: {
  escopo: EscopoConversa;
  texto: string;
  conversaId: string | null;
  extrator: ExtratorConhecimento;
  sinal: AbortSignal;
  /** O que a última resposta registrou/consultou (alvo de "essa informação", "esse valor"). */
  anteriores?: Anteriores;
}): Promise<ResultadoAprendizado> {
  const { escopo } = p;
  if (!escopo.permissoes.has("conhecimento:registrar"))
    return vazio("sem_permissao");
  if (contemCredencial(p.texto)) return vazio("credencial");
  // Só frases de registro, atualização, correção ou orientação podem virar conhecimento. Consulta,
  // planejamento, pedido de execução, autorização e hipótese nunca gravam (nem citando preços).
  const analise = analisarIntencao(p.texto);
  const texto = analise.textoAprendivel;
  if (!texto) return vazio(MOTIVO_DA_INTENCAO[analise.principal]);
  const aprendiveis = analise.frases.filter((f) =>
    INTENCOES_QUE_APRENDEM.has(f.intencao),
  );
  const orientacoes = aprendiveis
    .filter((f) => f.intencao === "orientacao")
    .map((f) => f.frase);
  const correcoes = aprendiveis
    .filter((f) => f.intencao === "correcao")
    .map((f) => f.frase);
  // Frases com dados (valores, contatos…) vão ao extrator; afirmações gerais, sem modelo.
  const declarativas = aprendiveis
    .filter((f) => f.intencao !== "orientacao")
    .map((f) => f.frase);
  const comDados = declarativas.filter((f) => temSinaisDeConhecimento(f));
  const textoDados = comDados.join(" ");
  if (
    !orientacoes.length &&
    !correcoes.length &&
    !textoDados &&
    !declarativas.length
  )
    return vazio("sem_sinais");
  const confirmacao = confirmacaoDe(texto, escopo.papel);
  if (!confirmacao) return vazio("hipotese");

  // Conversa de uma empresa só registra nela; citar outra empresa pede a conversa certa.
  const contextosRegistro: ContextoEscopo[] = escopo.contextos.filter((c) =>
    escopo.modo === "geral" ? true : c.id === escopo.contexto.id,
  );
  if (escopo.modo === "contexto") {
    const grams = ngramas(texto, 3);
    const citadaFora = Object.entries(ECOSSISTEMA).find(
      ([slug, perfil]) =>
        slug !== escopo.contexto.slug &&
        perfil.apelidos.some((a) => grams.includes(a)),
    );
    if (citadaFora) {
      const r = vazio();
      r.esclarecimentos.push({
        pergunta: `Esta conversa é da ${escopo.contexto.nome}. Para registrar informações de outra empresa, use a conversa Geral.`,
      });
      return r;
    }
  }

  // Rota dos dados: serviços/valores recorrentes (qualquer empresa) × fornecimento de produtos.
  const nDados = normalizar(textoDados);
  const rotaServico =
    !!textoDados &&
    !!p.extrator.extrairServicos &&
    SINAIS_SERVICO.test(nDados) &&
    !SINAIS_FORNECIMENTO.test(nDados);
  let propostas: PropostaRegistro[] = [];
  let propostasServico: PropostaServico[] = [];
  try {
    if (rotaServico)
      propostasServico = await p.extrator.extrairServicos!(textoDados, p.sinal);
    if (textoDados && !propostasServico.length) {
      // A empresa é decidida pelo CÓDIGO; o extrator de fornecimento recebe a frase sem
      // "para a Vincis" (o 2B devolvia [] com a menção).
      propostas = await p.extrator.extrair(
        semMencaoDeEmpresas(textoDados, contextosRegistro),
        p.sinal,
      );
      if (!rotaServico && !propostas.length && p.extrator.extrairServicos) {
        const alternativas = await p.extrator.extrairServicos(
          textoDados,
          p.sinal,
        );
        if (SINAIS_SERVICO.test(nDados)) propostasServico = alternativas;
        // O 2B às vezes devolve [] no contrato de fornecimento para frases curtas ("A Gráfica X
        // fornece cartões por R$ 120") e acerta no de serviços: o mesmo conteúdo vira
        // fornecedor/produto/preço — e passa pela MESMA validação (ancoragem no texto).
        else propostas = alternativas.map(comoFornecimento);
      }
    }
  } catch {
    if (!orientacoes.length && !correcoes.length) return vazio("erro_extrator");
  }

  const resultado = vazio();
  resultado.confirmacao = confirmacao;
  const prov: Proveniencia = {
    origem: "conversa",
    confirmacao,
    usuarioId: escopo.usuarioId,
    conversaId: p.conversaId,
    evidencia: texto,
  };

  await comEscopo(escopoBanco(escopo), async (tx) => {
    const ids = contextosRegistro.map((c) => c.id);
    const tocadas = new Set<string>();
    const base = { tx, contextosRegistro, prov, resultado, tocadas };
    // 1) Correções (alvo inequívoco ou pergunta).
    const tratadas = correcoes.length
      ? await aplicarCorrecoes(base, correcoes, p.anteriores)
      : new Set<string>();
    // 2) Orientações duradouras.
    for (const o of orientacoes) await aprenderOrientacao(base, o);
    // 3) Dados estruturados (se as frases não foram consumidas por uma correção).
    const pendentes = comDados.filter((f) => !tratadas.has(f));
    let estruturado = false;
    if (pendentes.length) {
      if (propostasServico.length)
        estruturado = await aprenderServicos(
          base,
          textoDados,
          propostasServico,
        );
      if (!estruturado && propostas.length) {
        propostas = completarContatos(
          propostas,
          textoDados,
          await fornecedorCitado(tx, textoDados, ids),
        );
        const { fatos: validos, rejeitados } = validarPropostas(
          propostas,
          textoDados,
        );
        resultado.rejeitados = rejeitados;
        if (validos.length) {
          await aplicarFatosPropostos(tx, {
            escopo,
            contextosRegistro,
            texto: textoDados,
            fatos: validos,
            prov,
            resultado,
          });
          estruturado = true;
        }
      }
    }
    // 4) Afirmações sem estrutura comercial: conhecimento geral (a frase do proprietário).
    if (!estruturado && !resultado.esclarecimentos.length) {
      const livres = declarativas.filter(
        (f) =>
          !tratadas.has(f) &&
          !correcoes.includes(f) &&
          // Fornecimento sem dados válidos: aviso de "não registrei", não uma nota genérica.
          !SINAIS_FORNECIMENTO.test(normalizar(f)) &&
          (!comDados.includes(f) || !resultado.fatos.length),
      );
      const intencaoDe = new Map(
        analise.frases.map((x) => [x.frase, x.intencao]),
      );
      for (const f of livres)
        await aprenderConhecimentoGeral(
          base,
          f,
          REGISTRO_EXPLICITO.test(normalizar(f).replace(/^jardis\s*/, "")),
          intencaoDe.get(f) === "atualizacao",
        );
    }
    const alvo = [...tocadas];
    if (alvo.length)
      await reindexarEntidades(tx, [...alvo, ...(await vizinhosDe(tx, alvo))]);
    resultado.entidadeIds = [...new Set([...resultado.entidadeIds, ...alvo])];
  });
  return resultado;
}

/** Proposta do contrato de serviços lida como fornecimento (prestador → fornecedor, item → produto). */
function comoFornecimento(p: PropostaServico): PropostaRegistro {
  return {
    fornecedor: p.prestador,
    produto: p.servico,
    preco_reais: p.valor_reais,
    preco_anterior_reais: p.valor_anterior_reais,
    pedido_minimo_unidades: null,
    prazo_entrega_dias: null,
    prazo_dias_uteis: null,
    condicao_pagamento: null,
    disponibilidade: null,
    telefone: null,
    email: null,
  };
}

const REGISTRO_EXPLICITO =
  /^(registre|anote|guarde|memorize|lembre que|saiba que)\b/;

/** Resumo determinístico do que foi registrado (mostrado e falado: nunca depende do modelo). */
export function textoDoAprendizado(r: ResultadoAprendizado): string | null {
  const partes: string[] = [...(r.correcoes ?? [])];
  const todosEfetivos = r.fatos.filter(
    (f) => f.acao === "criado" || f.acao === "atualizado",
  );
  // Orientações e informações gerais: a frase do proprietário, confirmada como tal.
  for (const f of todosEfetivos) {
    if (f.atributo === "Orientação")
      partes.push(
        f.tipoEntidade === "aprendizado"
          ? `Guardei como preferência permanente: “${f.novo}”. Vou seguir isso nas próximas conversas.`
          : `${f.acao === "atualizado" ? "Atualizei" : "Registrei"} na ${f.contexto} como regra ou procedimento: “${f.novo}”.`,
      );
    else if (f.atributo === "Informação") {
      // Nome = resumo da própria frase → não repete entre parênteses.
      const assunto = f.novo.startsWith(f.entidade.replace(/…$/, ""))
        ? ""
        : ` (${f.entidade})`;
      partes.push(
        `${f.acao === "atualizado" ? "Atualizei" : "Registrei"} ${f.contexto === "Pessoal" ? "no seu contexto pessoal" : `na ${f.contexto}`}${assunto}: “${f.novo}”.${f.acao === "atualizado" ? " A versão anterior ficou no histórico." : ""}`,
      );
    }
  }
  const efetivos = todosEfetivos.filter(
    (f) => !["Orientação", "Informação", "Categoria"].includes(f.atributo),
  );
  const porAlvo = new Map<string, typeof efetivos>();
  const inferidos = new Set<string>();
  for (const f of efetivos) {
    const k = `${f.contexto}|${f.entidade}|${f.objeto ?? ""}`;
    porAlvo.set(k, [...(porAlvo.get(k) ?? []), f]);
  }
  for (const [k, itens] of porAlvo) {
    const [contexto, entidade, objeto] = k.split("|");
    const desc = lista(
      itens.map((f) =>
        f.acao === "atualizado"
          ? `${f.atributo.toLowerCase()} de ${f.anterior} para ${f.novo}`
          : `${f.atributo.toLowerCase()} ${f.novo}`,
      ),
      "e",
    );
    const verbo = itens.some((f) => f.acao === "atualizado")
      ? "Atualizei"
      : "Registrei";
    if (itens.some((f) => f.motivo === "contexto inferido"))
      inferidos.add(contexto);
    partes.push(
      `${verbo} na ${contexto}: ${entidade}${objeto ? `, ${objeto}` : ""} — ${desc}.`,
    );
  }
  for (const c of inferidos)
    partes.push(
      `Coloquei na ${c} por ser a empresa de compras; se for de outra empresa, é só dizer.`,
    );
  if (efetivos.some((f) => f.acao === "atualizado"))
    partes.push("O valor anterior ficou no histórico.");
  const inalterados = r.fatos.filter(
    (f) => f.acao === "inalterado" && f.atributo !== "Categoria",
  );
  if (inalterados.length && !todosEfetivos.length)
    partes.push(
      `Já estava registrado: ${inalterados.map((f) => `${f.atributo.toLowerCase()} ${f.novo}`).join("; ")}.`,
    );
  for (const c of r.fatos.filter((f) => f.acao === "conflito"))
    partes.push(
      `Não alterei ${c.atributo.toLowerCase()}${c.objeto ? ` de ${c.objeto}` : ""} em ${c.entidade} (registrado: ${c.anterior}; informado: ${c.novo}) porque ${c.motivo}. Qual é o valor correto?`,
    );
  for (const e of r.esclarecimentos) partes.push(e.pergunta);
  if (
    efetivos.length &&
    (r.confirmacao === "terceiro" || r.confirmacao === "nao_confirmado")
  )
    partes.push(
      `Ficou marcado como ${r.confirmacao === "terceiro" ? "informação de terceiro" : "não confirmado"}.`,
    );
  return partes.length ? partes.join(" ") : null;
}

const DOMINIOS_DE_FORNECIMENTO = new Set([
  "compras",
  "fornecedores",
  "produtos",
  "catalogo",
]);

/**
 * Empresa explicitamente indicada para um fornecedor na conversa Geral:
 * - uma empresa citada → ela (a Vincis ou o pessoal também podem ter fornecedores), exceto quando ela
 *   aparece como prestadora de outro serviço na frase ("campanha da Netviu") — aí é ambíguo;
 * - várias citadas → a única responsável por compras entre elas; senão, pergunta entre as citadas;
 * - nenhuma → sem indicação (vale a entidade já existente ou a regra de domínio).
 */
export function contextoExplicito<
  T extends { id: string; slug: string; nome: string },
>(texto: string, contextosRegistro: T[]): { contexto?: T; candidatos?: T[] } {
  const citados = contextosMencionados(texto, contextosRegistro);
  if (!citados.length) return {};
  const responsaveis = contextosParaTipo("fornecedor", contextosRegistro);
  if (citados.length === 1) {
    const c = citados[0];
    if (responsaveis.includes(c)) return { contexto: c };
    const prestaOutroServico = dominiosDaMensagem(texto).some(
      (d) =>
        !DOMINIOS_DE_FORNECIMENTO.has(d) &&
        ECOSSISTEMA[c.slug]?.dominios.includes(d),
    );
    return prestaOutroServico ? {} : { contexto: c };
  }
  const citadosResponsaveis = citados.filter((c) => responsaveis.includes(c));
  return citadosResponsaveis.length === 1
    ? { contexto: citadosResponsaveis[0] }
    : { candidatos: citados };
}

/**
 * Aplica fatos JÁ VALIDADOS: contexto correto, resolução de entidade, relações, fatos com histórico
 * e reindexação. Compartilhado pela conversa e pelos futuros agentes (servico-conhecimento).
 */
export async function aplicarFatosPropostos(
  tx: TransacaoJardis,
  p: {
    escopo: Pick<EscopoConversa, "modo">;
    contextosRegistro: Array<{ id: string; slug: string; nome: string }>;
    texto: string;
    fatos: FatoProposto[];
    prov: Proveniencia;
    resultado: ResultadoAprendizado;
  },
) {
  const { escopo, contextosRegistro, texto, prov, resultado } = p;
  const validos = p.fatos;
  const ids = contextosRegistro.map((c) => c.id);
  const tocadas = new Set<string>();
  const porFornecedor = new Map<string, FatoProposto[]>();
  for (const f of validos)
    porFornecedor.set(f.entidade.nome, [
      ...(porFornecedor.get(f.entidade.nome) ?? []),
      f,
    ]);

  // Empresa dita pelo proprietário tem prioridade sobre a regra de domínio (fornecedores → Nooo).
  const explicito =
    escopo.modo === "geral"
      ? contextoExplicito(texto, contextosRegistro)
      : { contexto: contextosRegistro[0] };

  for (const [nomeFornecedor, grupo] of porFornecedor) {
    const produtoCitado = grupo.find((g) => g.objeto)?.objeto?.nome;
    // 1) Fornecedor: existente (na empresa citada, se houver; senão em qualquer contexto autorizado),
    //    ambíguo ou novo. Cada empresa pode ter os próprios fornecedores, inclusive homônimos.
    const res = await resolverEntidade(
      tx,
      { tipo: "fornecedor", nome: nomeFornecedor },
      explicito.contexto ? [explicito.contexto.id] : ids,
    );
    let existente: EntidadeResumo | null = null;
    if (res.tipo === "existente") existente = res.entidade;
    else if (res.tipo === "ambigua") {
      existente = await desempatarPorProduto(tx, res.candidatos, produtoCitado);
      if (!existente) {
        const nomesCtx = new Map(contextosRegistro.map((c) => [c.id, c.nome]));
        resultado.esclarecimentos.push({
          pergunta: `Encontrei mais de um fornecedor para "${nomeFornecedor}": ${lista(
            res.candidatos.map(
              (c) => `${c.nome} (${nomesCtx.get(c.contextoId)})`,
            ),
          )}. A qual deles você se refere? Não registrei nada ainda.`,
        });
        continue;
      }
    }

    // 2) Contexto do registro.
    let contexto: { id: string; slug: string; nome: string } | undefined;
    let inferido = false;
    if (existente)
      contexto = contextosRegistro.find((c) => c.id === existente!.contextoId);
    else if (explicito.contexto) contexto = explicito.contexto;
    else {
      const responsaveis = contextosParaTipo("fornecedor", contextosRegistro);
      if (!explicito.candidatos && responsaveis.length === 1) {
        contexto = responsaveis[0];
        inferido = true;
      }
      if (!contexto) {
        const opcoes = explicito.candidatos ?? responsaveis;
        resultado.esclarecimentos.push({
          pergunta: `Em qual empresa devo registrar o fornecedor ${nomeFornecedor}: ${lista(
            (opcoes.length ? opcoes : contextosRegistro).map((c) => c.nome),
          )}? Não registrei nada ainda.`,
        });
        continue;
      }
    }
    if (!contexto) continue;
    const provCtx = { ...prov, contextoInferido: inferido };

    const fornecedor = existente
      ? { id: existente.id, nome: existente.nome, criada: false }
      : await garantirEntidade(tx, {
          contextoId: contexto.id,
          tipo: "fornecedor",
          nome: nomeFornecedor,
          prov: provCtx,
        });
    if (fornecedor.criada)
      resultado.entidadesNovas.push(
        `${fornecedor.nome} (fornecedor, ${contexto.nome})`,
      );
    tocadas.add(fornecedor.id);

    // 3) Produtos: primeiro entre os que o fornecedor já fornece ("o kit"), depois no contexto.
    const resolvidos = new Map<string, { id: string; nome: string } | null>();
    for (const f of grupo) {
      if (!f.objeto || resolvidos.has(f.objeto.nome)) continue;
      const citadas = tokenizar(f.objeto.nome);
      const doFornecedor = fornecedor.criada
        ? []
        : await produtosDoFornecedor(tx, fornecedor.id);
      const compativeis = doFornecedor.filter((pr) =>
        citadas.every((t) => pr.chave.split(" ").includes(t)),
      );
      if (compativeis.length === 1) {
        resolvidos.set(f.objeto.nome, {
          id: compativeis[0].id,
          nome: compativeis[0].nome,
        });
        continue;
      }
      const rp = await resolverEntidade(
        tx,
        { tipo: "produto", nome: f.objeto.nome },
        [contexto.id],
      );
      if (rp.tipo === "ambigua" || compativeis.length > 1) {
        const opcoes =
          rp.tipo === "ambigua"
            ? rp.candidatos.map((c) => c.nome)
            : compativeis.map((c) => c.nome);
        resultado.esclarecimentos.push({
          pergunta: `Qual produto você quis dizer com "${f.objeto.nome}": ${lista(opcoes)}?`,
        });
        resolvidos.set(f.objeto.nome, null);
        continue;
      }
      const produto =
        rp.tipo === "existente"
          ? { id: rp.entidade.id, nome: rp.entidade.nome, criada: false }
          : await garantirEntidade(tx, {
              contextoId: contexto.id,
              tipo: "produto",
              nome: f.objeto.nome,
              prov: provCtx,
            });
      if (produto.criada)
        resultado.entidadesNovas.push(
          `${produto.nome} (produto, ${contexto.nome})`,
        );
      resolvidos.set(f.objeto.nome, { id: produto.id, nome: produto.nome });
      await garantirRelacao(tx, {
        contextoId: contexto.id,
        origemId: fornecedor.id,
        tipo: "fornece",
        destinoId: produto.id,
        prov: provCtx,
      });
      tocadas.add(produto.id);
    }

    // 4) Fatos (com histórico e conflitos).
    for (const f of grupo) {
      const objeto = f.objeto ? resolvidos.get(f.objeto.nome) : undefined;
      if (f.objeto && !objeto) continue; // produto ambíguo: aguarda esclarecimento
      resultado.fatos.push(
        await registrarFato(tx, {
          contextoId: contexto.id,
          contextoNome: contexto.nome,
          entidade: { id: fornecedor.id, nome: fornecedor.nome },
          objeto: objeto ?? undefined,
          atributo: f.atributo,
          valor: f.valor,
          anteriorDeclarado: f.anteriorDeclarado,
          prov: provCtx,
        }),
      );
      if (inferido)
        resultado.fatos[resultado.fatos.length - 1].motivo ??=
          "contexto inferido";
    }
  }

  // 5) Projeção de busca (o nome dos vizinhos faz parte do documento deles).
  const alvo = [...tocadas];
  await reindexarEntidades(tx, [...alvo, ...(await vizinhosDe(tx, alvo))]);
  resultado.entidadeIds = alvo;
}

const escaparRegex = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Remove as menções às empresas do ecossistema ("para a Vincis", "da Nooo") do texto do extrator. */
export function semMencaoDeEmpresas(
  texto: string,
  contextos: Array<{ slug: string; nome: string }>,
): string {
  let saida = texto;
  for (const c of contextos) {
    if (c.slug === "pessoal") continue;
    saida = saida.replace(
      new RegExp(
        `\\s*,?\\s*(?<!\\p{L})(?:para|da|do|na|no|pela|pelo|à|ao)\\s+(?:(?<!\\p{L})(?:a|o)\\s+)?(?<!\\p{L})${escaparRegex(c.nome)}(?!\\p{L})`,
        "giu",
      ),
      "",
    );
  }
  return saida.replace(/\s{2,}/g, " ").trim() || texto;
}
