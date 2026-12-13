// Histórico da conversa enviado ao motor, com a origem de cada mensagem: o que tratou de dados do Jardis (interna)
// não sai para provedor externo. Sem "server-only": funções puras, testadas sem banco.
import type { MensagemMotor } from "@/features/motores/types/motor";

/** De onde veio uma resposta gravada: registros do Jardis (interna) ou páginas públicas. */
export function origemDaResposta(m: {
  papel: string;
  metadados: unknown;
}): Pick<MensagemMotor, "interna" | "publica"> {
  if (m.papel !== "assistente") return {};
  const d = (m.metadados ?? {}) as {
    modo?: string;
    motor?: string;
    conhecimento?: {
      usado?: unknown[];
      registrados?: number;
      preferencias?: number;
      interna?: boolean;
    };
    bloqueioProvedor?: string;
    pesquisa?: { ok?: boolean };
  };
  if (
    ["tarefa", "orquestrador"].includes(d.modo ?? "") ||
    d.conhecimento?.interna ||
    // Já foi recusada ao provedor por tratar das empresas: não sai depois, como histórico.
    /dados "(?!geral)/.test(d.bloqueioProvedor ?? "") ||
    d.conhecimento?.usado?.length ||
    d.conhecimento?.registrados ||
    d.conhecimento?.preferencias
  )
    return { interna: true };
  return d.pesquisa?.ok ? { publica: true } : {};
}

/**
 * Histórico enviado ao motor, da mensagem mais antiga à mais nova. `recentes` vem da mais nova para a mais
 * antiga; só entram as concluídas, até o limite de caracteres.
 */
export function historicoDaConversa(
  recentes: {
    papel: MensagemMotor["papel"];
    conteudo: string;
    estado?: string;
    metadados: unknown;
  }[],
  maximoCaracteres = 12_000,
): MensagemMotor[] {
  const historico: MensagemMotor[] = [];
  let total = 0;
  // A pergunta segue a marca da resposta que teve, mesmo que ela tenha falhado. Pergunta que não chegou a ter
  // resposta não foi classificada: fica no servidor. (A primeira é a mensagem atual.)
  let perguntaInterna = false;
  for (const m of recentes) {
    const origem = origemDaResposta(m);
    const interna: boolean =
      m.papel === "usuario" ? perguntaInterna : !!origem.interna;
    perguntaInterna = m.papel === "usuario" ? true : interna;
    if (m.estado && m.estado !== "concluida") continue;
    total += m.conteudo.length;
    if (total > maximoCaracteres) break;
    historico.unshift({
      papel: m.papel,
      // As fontes com links são para a tela; o modelo não precisa delas de novo.
      conteudo: m.conteudo.replace(/\n+\*\*Fontes[\s\S]*$/, ""),
      ...origem,
      ...(interna && { interna: true }),
    });
  }
  return historico;
}
