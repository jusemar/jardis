// Perguntas sobre QUAL inteligência responde ("qual IA você usa?", "que modelo é esse?") e pedidos de
// troca ("use a OpenAI nesta pergunta"). Respondidas pelo CÓDIGO a partir da configuração e do estado
// reais — o modelo local não sabe qual provedor está ativo e inventaria. Pura (testável).
import { normalizar } from "@/features/conhecimento/lib/texto";

const QUAL =
  /\b(qual|quais|que)\s+(e\s+)?(a\s+|o\s+)?(ia|inteligencia artificial|modelo( de linguagem)?|llm|provedor( de ia)?)\b/;
/** A pergunta é sobre o PRÓPRIO Jardis (não sobre IA em geral nem "modelo de negócio"). */
const SOBRE_SI =
  /\b(voce|vc|te|sendo usad[oa]|por tras|nesta conversa|aqui|responde|respondendo|esta usando|usa agora)\b/;
const ESSE =
  /\b(qual|que)\s+(e\s+)?(a\s+|o\s+)?(ia|modelo|llm|provedor)\s+(e\s+)?(esse|este|essa|esta)\b/;
const VOCE_E =
  /\bvoce\s+(e|eh)\s+(o\s+|a\s+)?(chat ?gpt|gpt[- ]?\d*|gemini|claude|qwen|openai)\b/;
const TROCAR =
  /\b(use|usa|usar|utilize|troque|trocar|mude|mudar|passe|passar|responda com|responder com)\b[^.?!]*\b(openai|chat ?gpt|gpt[- ]?\d*|gemini|claude|anthropic|ollama|qwen|modelo local|ia local)\b/;

export type PerguntaProvedor = "qual" | "trocar";

export function perguntaSobreProvedor(texto: string): PerguntaProvedor | null {
  const n = normalizar(texto)
    .replace(/^\s*(ola|oi)?[\s,]*jardis[\s,:;!.-]*/, "")
    .trim();
  if (TROCAR.test(n)) return "trocar";
  if (VOCE_E.test(n)) return "qual";
  if (ESSE.test(n)) return "qual";
  if (QUAL.test(n) && SOBRE_SI.test(n)) return "qual";
  return null;
}

export type ProvedorParaResposta = {
  id: string;
  nome: string;
  modelo: string | null;
  padrao: boolean;
  estado: string;
  motivo: string;
};

/** Texto da resposta (do código), a partir do resumo real dos provedores. */
export function textoSobreProvedor(
  tipo: PerguntaProvedor,
  texto: string,
  provedores: ProvedorParaResposta[],
  /** O modelo local responde no lugar do provedor bloqueado? (configuração `ia.alternativaLocal`) */
  alternativaLocal = true,
): string {
  const ativo = provedores.find((p) => p.padrao);
  const local = provedores.find((p) => p.id === "ollama");
  const semModelo = !!ativo && ativo.estado !== "ativo" && !alternativaLocal;
  const atual =
    ativo && ativo.estado === "ativo"
      ? `${ativo.nome}${ativo.modelo ? `, modelo ${ativo.modelo}` : ""}`
      : `${local?.nome ?? "modelo local"}${local?.modelo ? `, modelo ${local.modelo}` : ""}`;
  const base = semModelo
    ? `O modelo selecionado é ${ativo.nome}${ativo.modelo ? `, modelo ${ativo.modelo}` : ""}, mas ele não está liberado: ${ativo.motivo}. Nenhum outro modelo responde no lugar, porque a substituição automática está desligada. A memória, as regras e as permissões são do Jardis, não do modelo.`
    : `As minhas respostas são geradas agora por ${atual}. A memória, as regras e as permissões são do Jardis, não do modelo.`;
  if (tipo === "qual") {
    const bloqueado =
      ativo && ativo.estado !== "ativo" && !semModelo
        ? ` O provedor configurado como padrão (${ativo.nome}) não está liberado: ${ativo.motivo}; por isso continuo no modelo local, que você autorizou como alternativa.`
        : "";
    return `${base}${bloqueado}`;
  }
  const n = normalizar(texto);
  const alvo = provedores.find((p) =>
    p.id === "ollama"
      ? /\b(ollama|qwen|modelo local|ia local)\b/.test(n)
      : p.id === "openai"
        ? /\b(openai|chat ?gpt|gpt[- ]?\d*)\b/.test(n)
        : p.id === "anthropic"
          ? /\b(claude|anthropic)\b/.test(n)
          : /\bgemini\b/.test(n),
  );
  if (!alvo) return base;
  if (alvo.estado === "ativo") return `${base} Já é o provedor em uso.`;
  const situacao =
    alvo.estado === "disponivel"
      ? "está liberado, mas não é o provedor padrão"
      : `não pode ser usado agora: ${alvo.motivo}`;
  return `${base} ${alvo.nome} ${situacao}. Eu não troco de provedor pela conversa: a escolha é feita pelo proprietário em Configurações → Provedores e consumo, e escolher um provedor pago não autoriza gastos — o orçamento é conferido a cada uso.`;
}
