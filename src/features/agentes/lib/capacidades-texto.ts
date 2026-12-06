import { normalizar } from "@/features/conhecimento/lib/texto";

// Parte PURA das respostas sobre capacidades: reconhecer a pergunta e escrever a resposta a partir do
// estado real (fornecido por `capacidades.ts`). Sem banco, para testes de unidade.

export type SituacaoAgente =
  | "disponivel" // implementado e disponível para este usuário
  | "sem_permissao" // implementado, mas não autorizado para este usuário
  | "indisponivel" // implementado, mas temporariamente fora de operação (pausado/executor desligado)
  | "colaboracao"; // acionado só por outro agente

export type DisponibilidadeAgente = {
  slug: string;
  nome: string;
  descricao: string;
  situacao: SituacaoAgente;
};

export type TopicoCapacidade =
  | "pesquisa"
  | "agentes"
  | "acoes"
  | "memoria"
  | "voz"
  | "arquivos"
  | "limites"
  | "geral";

// Recursos do PRÓPRIO Jardis (conjunto fechado por natureza: são as funções do sistema, não assuntos
// de conversa). Cada família reconhece o recurso de que a pergunta trata.
const FAMILIAS: [Exclude<TopicoCapacidade, "geral" | "limites">, RegExp][] = [
  [
    "pesquisa",
    /\b(pesquis\w*|busc\w*|procur\w*|internet|web|online|on line|atualizad\w*|paginas?|tempo real|noticia\w*|sites?|google)\b/,
  ],
  [
    "agentes",
    /\b(agentes?|ferramentas?|recursos?|funcionalidades?|funcoes|capacidades?|habilidades?)\b/,
  ],
  [
    "acoes",
    /\b(compr(ar|e|as?|ou)|pag(ar|ue|amentos?|ou)|envi(ar|e|ou)|mand(ar|e|ou)|e ?mails?|whatsapp|mensagens?|negoci\w*|cotac(ao|oes)|cot(ar|e)|public(ar|que|acao|acoes)|contat\w*|ligar|ligue|agend(ar|e|amentos?)|catalogos?|execut(ar|e)|acoes)\b/,
  ],
  [
    "memoria",
    /\b(lembr\w*|memoria|aprend\w*|guard\w*|registr\w*|anot\w*|esquec\w*)\b/,
  ],
  ["voz", /\b(voz|falar|fala|ouvir|escut\w*|audio|conversar falando)\b/],
  [
    "arquivos",
    /\b(arquivos?|documentos?|planilhas?|pdfs?|imagens?|fotos?|anex\w*)\b/,
  ],
];

const SUJEITO = /\b(voce|vc|jardis|tu)\b/;
const CAPAZ =
  /\b(consegue|consegues|conseguiria|sabe|e capaz|tem como|da conta|pode|podes|poderia|faz|fazes|tem acesso|acessa)\b/;
const META =
  /\b(o que (voce|o jardis|jardis) (ainda )?(nao )?(consegue|pode|sabe|faz)( fazer)?( hoje| ainda| por mim| para mim)?\s*$|quais (sao )?(os |as )?(seus |suas )?(agentes|ferramentas|recursos|capacidades|funcionalidades|funcoes|habilidades|limitacoes)|(suas|seus) (capacidades|limitacoes|limites|funcionalidades|recursos|agentes|ferramentas)|como voce funciona|para que (voce )?serve)\b/;
// "O que você sabe SOBRE a rotina da Vincis?" é consulta à memória, não pergunta sobre capacidades: a
// meta-pergunta "o que você sabe/consegue/faz" só vale quando a frase termina nela (ou em "fazer").
const LIMITES =
  /\b(nao consegue|nao pode|nao sabe|limitac\w*|limites?|ainda nao)\b/;

/**
 * Pergunta sobre o que o PRÓPRIO Jardis consegue fazer ("você consegue pesquisar…?", "quais agentes
 * você tem?", "o que você não consegue fazer?"). Exige pergunta + (meta-pergunta sobre capacidades ou
 * sujeito "você/Jardis" + verbo de capacidade + um recurso do sistema). "Você sabe o que é uma API?" e
 * "você pode me explicar…?" não são sobre recursos do sistema e seguem para a conversa normal.
 */
export function perguntaSobreCapacidade(texto: string): boolean {
  const n = normalizar(texto)
    .replace(/^\s*(ola|oi)?[\s,]*jardis[\s,:;!.-]*/, "")
    .trim();
  const pergunta =
    texto.includes("?") ||
    /^(o que|quais|qual|como|voce|vc|sera que|sabe|consegue|pode)\b/.test(n);
  if (!pergunta) return false;
  if (META.test(n)) return true;
  return (
    SUJEITO.test(n) && CAPAZ.test(n) && FAMILIAS.some(([, re]) => re.test(n))
  );
}

export function topicosDaCapacidade(texto: string): TopicoCapacidade[] {
  const n = normalizar(texto);
  const t: TopicoCapacidade[] = FAMILIAS.filter(([, re]) => re.test(n)).map(
    ([nome]) => nome,
  );
  if (LIMITES.test(n)) t.push("limites");
  return t.length ? [...new Set(t)] : ["geral"];
}

const ROTULO: Record<SituacaoAgente, string> = {
  disponivel: "disponível para você",
  sem_permissao: "existe, mas a sua conta não tem permissão para solicitá-lo",
  indisponivel: "existe, mas está temporariamente indisponível",
  colaboracao: "é acionado automaticamente depois de uma pesquisa",
};

const ACOES_FUTURAS =
  "Ações externas — enviar e-mails ou mensagens de WhatsApp, contatar fornecedores, pedir cotações, negociar, comprar, pagar, alterar catálogos ou publicar conteúdo — ainda não estão habilitadas. Estão previstas para as próximas etapas (cotações, negociação e compras, catálogo da Nooo e, depois, marketing) e, quando existirem, cada uma vai exigir a sua aprovação específica.";

function frasePesquisa(pesquisa: DisponibilidadeAgente | undefined) {
  if (!pesquisa)
    return "Ainda não tenho um agente de pesquisa na internet. Nas conversas, respondo com o conhecimento do modelo, que pode estar desatualizado.";
  const escopo =
    "a pesquisa na internet do Jardis é feita pelo agente Pesquisa de Fornecedores: ele procura fornecedores de um produto em páginas públicas, lê as páginas e registra as fontes, e a Análise Comercial compara os resultados em seguida. Cada pesquisa vira uma tarefa que você acompanha em Tarefas";
  const inicio =
    pesquisa.situacao === "disponivel"
      ? `Sim, com um escopo definido: ${escopo}. Para usar, peça, por exemplo: “pesquise fornecedores de capacetes”.`
      : pesquisa.situacao === "sem_permissao"
        ? `Hoje ${escopo}; esse agente existe, mas a sua conta não tem permissão para solicitá-lo.`
        : `Hoje ${escopo}; no momento ele está temporariamente indisponível.`;
  return `${inicio} Pesquisa geral na internet (notícias, cotações do dia, outros assuntos) ainda não existe: nas conversas, respondo com o conhecimento do modelo, que pode estar desatualizado.`;
}

/** Texto determinístico, só com o que a pergunta tratou. Por voz, mais curto. */
export function textoDasCapacidades(
  topicos: TopicoCapacidade[],
  lista: DisponibilidadeAgente[],
  modoVoz: boolean,
): string {
  const pesquisa = lista.find((a) => a.slug === "pesquisa-fornecedores");
  const partes: string[] = [];
  const quer = (t: TopicoCapacidade) => topicos.includes(t);
  if (quer("pesquisa")) partes.push(frasePesquisa(pesquisa));
  if (quer("agentes"))
    partes.push(
      modoVoz
        ? `Tenho ${lista.length} agentes: ${lista.map((a) => `${a.nome}, que ${ROTULO[a.situacao]}`).join("; ")}.`
        : `Agentes do Jardis hoje:\n${lista.map((a) => `- **${a.nome}** — ${a.descricao} (${ROTULO[a.situacao]})`).join("\n")}\nVocê acompanha o andamento em Tarefas.`,
    );
  if (quer("acoes") || quer("limites")) partes.push(ACOES_FUTURAS);
  if (quer("memoria"))
    partes.push(
      "Guardo o que você me conta — sobre você ou sobre as empresas — como conhecimento do Jardis, com histórico, e uso quando a conversa precisa. Você pode corrigir ou invalidar um registro. Não gravo suposições nem pedidos.",
    );
  if (quer("voz"))
    partes.push(
      "Converso por texto e por voz: o reconhecimento de fala e a voz funcionam localmente, sem serviço pago.",
    );
  if (quer("arquivos") || quer("limites"))
    partes.push(
      "Ainda não leio arquivos, documentos, planilhas ou imagens enviados na conversa.",
    );
  if (quer("geral") || (quer("limites") && !quer("pesquisa")))
    partes.unshift(
      quer("limites")
        ? "Ainda não faço pesquisas gerais na internet: a pesquisa disponível é a de fornecedores, por agente."
        : `Converso e explico assuntos em geral, guardo e recupero o que você me conta sobre você e as empresas e, por agente, ${pesquisa?.situacao === "disponivel" ? "pesquiso" : "posso pesquisar"} fornecedores em páginas públicas e analiso os resultados, em tarefas que você acompanha.`,
    );
  if (quer("geral")) partes.push(ACOES_FUTURAS);
  const texto = partes.join(modoVoz ? " " : "\n\n");
  if (!modoVoz) return texto;
  // Por voz: as duas primeiras frases de cada parte, sem listas.
  return partes
    .map((p) =>
      p
        .replace(/\*\*/g, "")
        .split(/(?<=[.!?])\s+/)
        .slice(0, 2)
        .join(" "),
    )
    .join(" ");
}
