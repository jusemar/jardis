// Política de ENVIO MÍNIMO para provedores externos (complementa o EgressGuard do OpenJarvis):
// só sai do servidor o necessário para a tarefa, nas classes de dados autorizadas, com
// identificadores pessoais e segredos mascarados. Pura e testável.
import type { MensagemMotor } from "../types/motor";
import type { ClasseDados } from "./politica-ia";

const SEGREDO =
  /\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+)\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/g;
const EMAIL = /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g;
const CPF = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const CNPJ = /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g;
const TELEFONE = /(\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/g;
const CARTAO = /\b(?:\d[ -]?){13,19}\b/g;

/** Em páginas públicas, 11 dígitos seguidos podem ser um celular: só a pontuação de CPF o identifica. */
const CPF_FORMATADO =
  /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\bCPF\D{0,12}\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/gi;
const CARTAO_FORMATADO = /\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g;

/** Bloco que o Jardis acrescenta à mensagem (conhecimento das empresas). */
const BLOCO_JARDIS =
  /\[Informações do Jardis para esta mensagem[^\]]*\]\n[\s\S]*?\n\n\[Mensagem do usuário\]\n/;

export function mascarar(texto: string): { texto: string; mascarados: number } {
  let n = 0;
  const trocar = (rotulo: string) => () => {
    n++;
    return `[${rotulo}]`;
  };
  const saida = texto
    .replace(SEGREDO, trocar("SEGREDO REMOVIDO"))
    .replace(EMAIL, trocar("E-MAIL"))
    .replace(CNPJ, trocar("CNPJ"))
    .replace(CPF, trocar("CPF"))
    .replace(CARTAO, trocar("NÚMERO"))
    .replace(TELEFONE, trocar("TELEFONE"));
  return { texto: saida, mascarados: n };
}

/** Conteúdo de terceiros, público: telefone e CNPJ de empresa ficam; segredo, e-mail, CPF e cartão saem. */
export function mascararPublico(texto: string) {
  let n = 0;
  const trocar = (rotulo: string) => () => {
    n++;
    return `[${rotulo}]`;
  };
  const saida = texto
    .replace(SEGREDO, trocar("SEGREDO REMOVIDO"))
    .replace(EMAIL, trocar("E-MAIL"))
    .replace(CPF_FORMATADO, trocar("CPF"))
    .replace(CARTAO_FORMATADO, trocar("NÚMERO"));
  return { texto: saida, mascarados: n };
}

/** Classe dos dados do pedido (a mais protegida encontrada). */
export function classificarDados(mensagens: MensagemMotor[]): ClasseDados {
  // O que é público já sai mascarado: o e-mail de uma loja não torna o pedido "pessoal".
  const tudo = mensagens
    .map((m) =>
      m.publica
        ? // Os números que ficaram são telefones e CNPJs publicados: não parecem CPF nem cartão.
          mascararPublico(m.conteudo).texto.replace(/\d/g, "#")
        : m.conteudo,
    )
    .join("\n");
  if (new RegExp(SEGREDO.source).test(tudo)) return "sensivel";
  if (
    new RegExp(CPF.source).test(tudo) ||
    new RegExp(EMAIL.source).test(tudo) ||
    new RegExp(CARTAO.source).test(tudo)
  )
    return "pessoal";
  if (BLOCO_JARDIS.test(tudo)) return "empresarial";
  return "geral";
}

/**
 * Prepara o pedido para um provedor EXTERNO: sem dados empresariais quando não autorizados (o
 * conhecimento das empresas fica no servidor), com mascaramento sempre e histórico mínimo.
 */
export function prepararEnvioExterno(
  mensagens: MensagemMotor[],
  opcoes: { dadosPermitidos: ClasseDados[]; historicoMaximo?: number },
): { mensagens: MensagemMotor[]; mascarados: number; blocosRemovidos: number } {
  const empresarial = opcoes.dadosPermitidos.includes("empresarial");
  const sistema = mensagens.filter((m) => m.papel === "sistema");
  const conversa = mensagens
    .filter((m) => m.papel !== "sistema" && (empresarial || !m.interna))
    .slice(-(opcoes.historicoMaximo ?? 6));
  let mascarados = 0;
  let blocosRemovidos = 0;
  const saida = [...sistema, ...conversa].map((m) => {
    let conteudo = m.conteudo;
    if (!empresarial && BLOCO_JARDIS.test(conteudo)) {
      conteudo = conteudo.replace(BLOCO_JARDIS, "");
      blocosRemovidos++;
    }
    const r = m.publica ? mascararPublico(conteudo) : mascarar(conteudo);
    mascarados += r.mascarados;
    return { ...m, conteudo: r.texto };
  });
  return { mensagens: saida, mascarados, blocosRemovidos };
}
