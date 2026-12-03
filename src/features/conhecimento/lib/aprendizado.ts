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
  Proveniencia,
  ResultadoAprendizado,
} from "../types/conhecimento";
import { reindexarEntidades, vizinhosDe } from "./indexar";
import {
  classificarCerteza,
  contextosMencionados,
  contextosParaTipo,
  ehPerguntaDireta,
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
import { ngramas, tokenizar } from "./texto";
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

const lista = (nomes: string[]) =>
  nomes.length <= 1
    ? (nomes[0] ?? "")
    : `${nomes.slice(0, -1).join(", ")} ou ${nomes[nomes.length - 1]}`;

export async function aprenderDaMensagem(p: {
  escopo: EscopoConversa;
  texto: string;
  conversaId: string | null;
  extrator: ExtratorConhecimento;
  sinal: AbortSignal;
}): Promise<ResultadoAprendizado> {
  const { escopo, texto } = p;
  if (!escopo.permissoes.has("conhecimento:registrar"))
    return vazio("sem_permissao");
  if (contemCredencial(texto)) return vazio("credencial");
  if (ehPerguntaDireta(texto)) return vazio("pergunta");
  if (!temSinaisDeConhecimento(texto)) return vazio("sem_sinais");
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

  let propostas: PropostaRegistro[];
  try {
    propostas = await p.extrator.extrair(texto, p.sinal);
  } catch {
    return vazio("erro_extrator");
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
    propostas = completarContatos(
      propostas,
      texto,
      await fornecedorCitado(tx, texto, ids),
    );
    const { fatos: validos, rejeitados } = validarPropostas(propostas, texto);
    resultado.rejeitados = rejeitados;
    if (!validos.length) return;
    await aplicarFatosPropostos(tx, {
      escopo,
      contextosRegistro,
      texto,
      fatos: validos,
      prov,
      resultado,
    });
  });
  return resultado;
}

/** Resumo determinístico do que foi registrado (mostrado e falado: nunca depende do modelo). */
export function textoDoAprendizado(r: ResultadoAprendizado): string | null {
  const partes: string[] = [];
  const efetivos = r.fatos.filter(
    (f) => f.acao === "criado" || f.acao === "atualizado",
  );
  const porAlvo = new Map<string, typeof efetivos>();
  for (const f of efetivos) {
    const k = `${f.contexto}|${f.entidade}|${f.objeto ?? ""}`;
    porAlvo.set(k, [...(porAlvo.get(k) ?? []), f]);
  }
  for (const [k, itens] of porAlvo) {
    const [contexto, entidade, objeto] = k.split("|");
    const desc = itens
      .map((f) =>
        f.acao === "atualizado"
          ? `${f.atributo.toLowerCase()} de ${f.anterior} para ${f.novo}`
          : `${f.atributo.toLowerCase()} ${f.novo}`,
      )
      .join("; ");
    const verbo = itens.some((f) => f.acao === "atualizado")
      ? "Atualizei"
      : "Registrei";
    const inferido = itens.some((f) => f.motivo === "contexto inferido");
    partes.push(
      `${verbo} na ${contexto}${inferido ? " (empresa responsável por fornecedores e compras)" : ""}: ${entidade}${objeto ? `, ${objeto}` : ""} — ${desc}.`,
    );
  }
  if (efetivos.some((f) => f.acao === "atualizado"))
    partes.push("O valor anterior ficou no histórico.");
  const inalterados = r.fatos.filter((f) => f.acao === "inalterado");
  if (inalterados.length && !efetivos.length)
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

  for (const [nomeFornecedor, grupo] of porFornecedor) {
    const produtoCitado = grupo.find((g) => g.objeto)?.objeto?.nome;
    // 1) Fornecedor: existente em algum contexto autorizado, ambíguo ou novo.
    const res = await resolverEntidade(
      tx,
      { tipo: "fornecedor", nome: nomeFornecedor },
      ids,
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
    else if (escopo.modo === "contexto") contexto = contextosRegistro[0];
    else {
      const responsaveis = contextosParaTipo("fornecedor", contextosRegistro);
      const citados = contextosMencionados(texto, contextosRegistro).filter(
        (c) => responsaveis.includes(c),
      );
      if (citados.length === 1) contexto = citados[0];
      else if (!citados.length && responsaveis.length === 1) {
        contexto = responsaveis[0];
        inferido = true;
      }
      if (!contexto) {
        resultado.esclarecimentos.push({
          pergunta: `Em qual empresa devo registrar o fornecedor ${nomeFornecedor}: ${lista(
            (responsaveis.length ? responsaveis : contextosRegistro).map(
              (c) => c.nome,
            ),
          )}?`,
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
