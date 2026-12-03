// Validação DETERMINÍSTICA das propostas do extrator. Regra central contra alucinação:
// todo nome e todo valor precisa estar ANCORADO na mensagem do usuário. O que o modelo
// inventar (número que não foi dito, fornecedor que não aparece) é rejeitado.
import type { ValorFato } from "@/db/tables/conhecimento";

import { ECOSSISTEMA } from "../constants/ecossistema";
import type {
  FatoProposto,
  PropostaRegistro,
  Rejeicao,
} from "../types/conhecimento";
import { contemCredencial } from "./segredos";
import { nomeAncorado, nomeLimpo, normalizar, numeroAncorado } from "./texto";

const NOMES_PROIBIDOS = new Set([
  "jardis",
  "fornecedor",
  "fornecedora",
  "distribuidora",
  "produto",
  "empresa",
  "cliente",
  "loja",
  ...Object.values(ECOSSISTEMA).flatMap((p) => p.apelidos),
]);

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

function nomeValido(
  nome: string | null,
  texto: string,
  campo: string,
  rej: Rejeicao[],
): string | null {
  if (!nome) return null;
  const limpo = nomeLimpo(nome);
  const n = normalizar(limpo);
  if (!n || n.length < 2 || limpo.length > 120) {
    rej.push({ campo, motivo: "nome inválido" });
    return null;
  }
  if (NOMES_PROIBIDOS.has(n)) {
    rej.push({ campo, motivo: `"${limpo}" não é nome de ${campo}` });
    return null;
  }
  if (!nomeAncorado(limpo, texto)) {
    rej.push({ campo, motivo: `"${limpo}" não aparece na mensagem` });
    return null;
  }
  return limpo;
}

function numeroValido(
  valor: number | null,
  texto: string,
  campo: string,
  rej: Rejeicao[],
  limites: { min: number; max: number; inteiro?: boolean },
): number | null {
  if (valor === null || valor === undefined) return null;
  if (
    !Number.isFinite(valor) ||
    valor < limites.min ||
    valor > limites.max ||
    (limites.inteiro && !Number.isInteger(valor))
  ) {
    rej.push({ campo, motivo: "valor fora do intervalo" });
    return null;
  }
  if (!numeroAncorado(valor, texto)) {
    rej.push({ campo, motivo: `o número ${valor} não aparece na mensagem` });
    return null;
  }
  return valor;
}

function textoValido(
  valor: string | null,
  texto: string,
  campo: string,
  rej: Rejeicao[],
  max = 120,
): string | null {
  if (!valor) return null;
  const v = valor.replace(/\s+/g, " ").trim();
  if (!v || v.length > max || contemCredencial(v)) {
    rej.push({ campo, motivo: "texto inválido" });
    return null;
  }
  if (!nomeAncorado(v, texto)) {
    rej.push({ campo, motivo: `"${v}" não aparece na mensagem` });
    return null;
  }
  return v;
}

function dinheiro(valor: number): ValorFato {
  return {
    tipo: "dinheiro",
    valor: Math.round(valor * 100) / 100,
    moeda: "BRL",
  };
}

/** Telefones e e-mails da mensagem (extração determinística, sem modelo). */
export function contatosNoTexto(texto: string) {
  const emails = [
    ...texto.matchAll(/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi),
  ].map((m) => m[0].replace(/[.,;:]+$/, "").toLowerCase());
  const telefones = [
    ...texto.matchAll(
      /(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?(?:9\s?)?\d{4}[-\s]?\d{4}\b/g,
    ),
  ]
    .map((m) => m[0].trim())
    .filter((t) => t.replace(/\D/g, "").length >= 8);
  return { emails: [...new Set(emails)], telefones: [...new Set(telefones)] };
}

/**
 * Converte as propostas do modelo em fatos validados. Devolve também o que foi rejeitado e por quê
 * (registrado na auditoria técnica, nunca gravado como conhecimento).
 */
export function validarPropostas(
  propostas: PropostaRegistro[],
  texto: string,
): { fatos: FatoProposto[]; rejeitados: Rejeicao[] } {
  const fatos: FatoProposto[] = [];
  const rej: Rejeicao[] = [];
  if (contemCredencial(texto))
    return {
      fatos,
      rejeitados: [{ campo: "mensagem", motivo: "contém credencial" }],
    };
  const diasUteis = /\buteis\b/.test(normalizar(texto));
  const contatos = contatosNoTexto(texto);

  for (const p of propostas) {
    const fornecedor = nomeValido(p.fornecedor, texto, "fornecedor", rej);
    if (!fornecedor) continue;
    const entidade = { tipo: "fornecedor" as const, nome: fornecedor };
    const produtoNome = nomeValido(p.produto, texto, "produto", rej);
    const objeto = produtoNome
      ? { tipo: "produto" as const, nome: produtoNome }
      : undefined;
    // Normaliza nomes iguais ao fornecedor (o 2B às vezes repete o fornecedor como produto).
    const objetoFinal =
      objeto && normalizar(objeto.nome) !== normalizar(fornecedor)
        ? objeto
        : undefined;

    const preco = numeroValido(p.preco_reais, texto, "preco", rej, {
      min: 0.01,
      max: 10_000_000,
    });
    const anterior = numeroValido(
      p.preco_anterior_reais,
      texto,
      "preco_anterior",
      rej,
      { min: 0.01, max: 10_000_000 },
    );
    if (preco !== null) {
      if (!objetoFinal)
        rej.push({ campo: "preco", motivo: "preço sem produto identificado" });
      else
        fatos.push({
          entidade,
          objeto: objetoFinal,
          atributo: "preco",
          valor: dinheiro(preco),
          ...(anterior !== null &&
            anterior !== preco && { anteriorDeclarado: dinheiro(anterior) }),
        });
    }
    const minimo = numeroValido(
      p.pedido_minimo_unidades,
      texto,
      "pedido_minimo",
      rej,
      { min: 1, max: 1_000_000, inteiro: true },
    );
    if (minimo !== null)
      fatos.push({
        entidade,
        objeto: objetoFinal,
        atributo: "pedido_minimo",
        valor: { tipo: "quantidade", valor: minimo, unidade: "unidades" },
      });
    const prazo = numeroValido(
      p.prazo_entrega_dias,
      texto,
      "prazo_entrega",
      rej,
      { min: 0, max: 365, inteiro: true },
    );
    if (prazo !== null)
      fatos.push({
        entidade,
        objeto: objetoFinal,
        atributo: "prazo_entrega",
        valor: {
          tipo: "prazo",
          valor: prazo,
          unidade: p.prazo_dias_uteis || diasUteis ? "dias_uteis" : "dias",
        },
      });
    const pagamento = textoValido(
      p.condicao_pagamento,
      texto,
      "condicao_pagamento",
      rej,
    );
    if (pagamento)
      fatos.push({
        entidade,
        atributo: "condicao_pagamento",
        valor: { tipo: "texto", valor: pagamento },
      });
    const disp = textoValido(
      p.disponibilidade,
      texto,
      "disponibilidade",
      rej,
      60,
    );
    if (disp && objetoFinal)
      fatos.push({
        entidade,
        objeto: objetoFinal,
        atributo: "disponibilidade",
        valor: { tipo: "texto", valor: disp },
      });

    // Contatos: só o que a extração determinística encontrou literalmente no texto.
    const email = p.email?.toLowerCase().trim();
    if (email) {
      if (RE_EMAIL.test(email) && contatos.emails.includes(email))
        fatos.push({
          entidade,
          atributo: "email",
          valor: { tipo: "email", valor: email },
        });
      else
        rej.push({ campo: "email", motivo: "e-mail não aparece na mensagem" });
    }
    const tel = p.telefone?.trim();
    if (tel) {
      const digitos = tel.replace(/\D/g, "");
      const achado = contatos.telefones.find((t) =>
        t.replace(/\D/g, "").endsWith(digitos.slice(-8)),
      );
      if (achado && digitos.length >= 8)
        fatos.push({
          entidade,
          atributo: "telefone",
          valor: { tipo: "telefone", valor: achado },
        });
      else
        rej.push({
          campo: "telefone",
          motivo: "telefone não aparece na mensagem",
        });
    }
  }

  // Sem duplicatas na mesma mensagem (mesma entidade, objeto e atributo: fica o primeiro).
  const vistos = new Set<string>();
  const unicos = fatos.filter((f) => {
    const k = `${normalizar(f.entidade.nome)}|${f.objeto ? normalizar(f.objeto.nome) : ""}|${f.atributo}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
  return { fatos: unicos, rejeitados: rej };
}

/** Texto curto e legível de um valor (notas, respostas e busca). */
export function formatarValor(v: ValorFato): string {
  switch (v.tipo) {
    case "dinheiro":
      return Number(v.valor).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      });
    case "quantidade":
      return `${v.valor} ${v.unidade ?? "unidades"}`;
    case "prazo":
      return `${v.valor} ${v.unidade === "dias_uteis" ? (v.valor === 1 ? "dia útil" : "dias úteis") : v.valor === 1 ? "dia" : "dias"}`;
    default:
      return String(v.valor);
  }
}

export function valoresIguais(a: ValorFato, b: ValorFato): boolean {
  if (a.tipo !== b.tipo) return false;
  if (typeof a.valor === "number" && typeof b.valor === "number")
    return (
      Math.abs(a.valor - b.valor) < 0.005 &&
      (a.unidade ?? "") === (b.unidade ?? "")
    );
  return normalizar(String(a.valor)) === normalizar(String(b.valor));
}
