// INTERPRETAÇÃO ÚNICA DO TURNO (2026-12-13). Toda mensagem, digitada ou falada, passa por aqui uma vez e sai
// com UMA decisão: pesquisar na conversa, perguntar antes, criar tarefa (só a pedido) ou entregar ao modelo.
// Substitui as listas de frases aceitas, que acertavam os exemplos conhecidos e perdiam as paráfrases.
// Etapas: 1) limpa a fala; 2) separa reclamação, correção e moldura do pedido do seu CONTEÚDO; 3) lê as partes
// (quem, produto, restrições, lugares); 4) compara com o pedido em andamento; 5) decide.
// O que o código não reconhece com segurança NÃO é descartado: vai ao modelo, que pode pedir a pesquisa pelo
// protocolo de `pedido-do-modelo.ts` (o código continua validando e executando).
// Nenhuma regra por segmento. Sem "server-only": funções puras, testadas sem rede.
import {
  distancia,
  municipioParecido,
  municipiosChamados,
  naoEhLugar,
} from "@/features/agentes/lib/sourcing/geografia";
import { normalizar } from "@/features/conhecimento/lib/texto";

import {
  BRASIL,
  type Busca,
  type BuscaAnterior,
  citaEmpresaPropria,
  descreverBusca,
  dobrar,
  e,
  finalidadeCitada,
  FORNECIMENTO,
  itemComprado,
  itensCitados,
  type LugarDaBusca,
  lugaresCitados,
  palavras,
  semPausas,
} from "./busca-conversa";

/** Como a mensagem se liga ao pedido em andamento. */
export type Relacao =
  "nova" | "continuacao" | "correcao" | "repeticao" | "reuso" | "social";

export type DecisaoTurno =
  | {
      acao: "pesquisa";
      busca: Busca;
      consulta: string;
      relacao: Relacao;
      /** Dito com todas as letras (pedido, lugar ou internet). Sem isso, os registros próprios têm prioridade. */
      firme: boolean;
    }
  | {
      acao: "esclarecer";
      pergunta: string;
      pendente: { tipo: "cidade" | "confirmar"; busca: Busca };
      relacao: Relacao;
    }
  | { acao: "tarefa"; texto: string; relacao: Relacao }
  | {
      acao: "modelo";
      relacao: Relacao;
      /** O modelo pode pedir uma pesquisa pública? Nunca quando a mensagem trata de registros próprios. */
      podePedirPesquisa: boolean;
      /** Dito com todas as letras ("mudando de assunto"): o histórico não acompanha. */
      mudouDeAssunto?: boolean;
    };

// ---- 1. limpeza da fala ---------------------------------------------------------------------------

const NAO_LETRA = "(?![\\p{L}\\p{N}])";
const ABERTURA = new RegExp(
  `^[\\s,.;:!…-]*(?:jardis|ol[áa]|oi|opa|ei|bom dia|boa tarde|boa noite|ent[ãa]o|olha(?: s[óo])?|veja bem|bem|bom|ah+|hum+|ahn|h[ãa]|tipo(?: assim)?|assim|certo|ok(?:ay)?|beleza|t[áa] bom|t[áa] certo|legal|valeu|obrigad[oa]|por favor|por gentileza|mas|ou seja|a[íi]|[óô]|o(?=\\s*[,.!])|ah t[áa]|t[áa](?=\\s*[.,!])|e a[íi]|sim|s[óo] (?=uma coisa)|uma coisa|deixa eu ver|[eé](?=\\s*(?:\\.\\.|…|,|(?:eu|que|ent[ãa]o|n[ãa]o|quero|queria|o seguinte|e)${NAO_LETRA})))${NAO_LETRA}[\\s,.;:!…-]*`,
  "iu",
);
const HESITACAO =
  /(?<![\p{L}])(?:[eé]+\s*(?:\.{2,}|…)|hum+|ahn+|h[ãa]+|n[ée](?=[\s,.?!]|$)|tipo assim|(?<=,\s?)(?:assim|tipo|sabe|entende)(?=\s?,)|por favor|por gentileza)\s*,?/giu;

export function limparFala(texto: string): string {
  let t = texto
    .replace(/\s+/g, " ")
    .replace(/(?<![\p{L}])pr[ao](?=\s)/giu, (m) =>
      /o$/i.test(m) ? "para o" : "para",
    )
    .replace(/(?<![\p{L}])pros(?=\s)/giu, "para os")
    .replace(/(?<![\p{L}])pras(?=\s)/giu, "para as")
    .replace(/(?<![\p{L}])t[ôo](?![\p{L}])/giu, "estou")
    .replace(/(?<![\p{L}])tava(?![\p{L}])/giu, "estava")
    .replace(/(?<![\p{L}])t[áa](?=\s)/giu, "está")
    .replace(/(?<![\p{L}])(?:vc|c[êe])(?![\p{L}])/giu, "você")
    .replace(HESITACAO, " ")
    .replace(/\s+([,.;?!])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  for (let i = 0; i < 6; i++) {
    const depois = t.replace(ABERTURA, "");
    // "Sim"/"Ok" sozinhos são a resposta inteira.
    if (depois === t || !/[\p{L}]/u.test(depois)) break;
    t = depois;
  }
  return t.replace(/^[\s,]+/, "").trim();
}

/**
 * O reconhecimento de voz cola ou separa palavras que soam juntas: "Encontagem" (em Contagem), "o Beraba"
 * (Uberaba), "Sopneus" (só pneus). Só desfaz quando o resultado é um município da base do IBGE, e a palavra dita
 * não é, ou quando é uma palavra do pedido em andamento.
 */
export function desfazerEmendas(texto: string, anterior?: Busca): string {
  const municipio = (t: string) => municipiosChamados(t).length > 0;
  return texto
    .replace(
      /(?<![\p{L}])(?:[EeIi][mn]|[Nn][oa])(\p{Ll}{5,})(?![\p{L}])/gu,
      (tudo, resto: string) =>
        !municipio(tudo) && municipio(resto)
          ? `em ${resto[0]!.toUpperCase()}${resto.slice(1)}`
          : tudo,
    )
    .replace(
      /(?<![\p{L}])([OoAa]) (\p{Lu}\p{Ll}{3,})(?![\p{L}])/gu,
      (tudo, artigo: string, resto: string) => {
        if (municipio(resto)) return tudo;
        const juntos = [artigo, ...(/o/i.test(artigo) ? ["u"] : [])]
          .map((v) => `${v.toUpperCase()}${resto.toLowerCase()}`)
          .find(municipio);
        return juntos ?? tudo;
      },
    )
    .replace(
      /(?<![\p{L}])([Ss])[oó](\p{Ll}{4,})(?![\p{L}])/gu,
      (tudo, inicial: string, resto: string) =>
        anterior && palavras(descreverBusca(anterior)).includes(dobrar(resto))
          ? `${inicial}ó ${resto}`
          : tudo,
    );
}

// ---- 2. reclamação, correção e moldura do pedido ----------------------------------------------------

/** "Não é isso.", "você entendeu errado": diz que houve erro, não o que se quer. */
const RECLAMACAO =
  /^(?:(?:n[aã]o[\s,.]+)*n[aã]o\s+(?:[eé]|foi|era)\s+(?:bem\s+)?(?:isso|isto|esse|essa)(?:\s+a[ií])?(?:\s+(?:que|o que)\s+(?:eu\s+)?(?:quis\s+dizer|estou\s+\p{L}+|(?:te\s+)?(?:pedi|falei|disse|quero|queria|perguntei)))?|(?:voc[eê]\s+)?(?:me\s+|est[aá]\s+)?(?:entendeu|entendendo|ouviu|escutou|compreendeu)\s+(?:tudo\s+|me\s+)?(?:errado|mal|diferente)|(?:isso\s+)?est[aá]\s+(?:tudo\s+)?errado|nada\s+disso|errado|(?:n[aã]o\s+)?(?:eu\s+)?(?:falei|disse)\s+errado|me\s+enganei|(?:e\s+)?(?:a\s+cidade|o\s+lugar|o\s+produto)\s+(?:tamb[eé]m\s+)?(?:est[aá]|[eé]|era|veio)\s+errad[oa]|n[aã]o(?=\s*[,.]))(?![\p{L}])[\s,.;:!-]*/iu;
/** "Na verdade", "eu quis dizer que": o que vem depois corrige o que foi dito. */
const CORRIGE =
  /^(?:na\s+(?:verdade|realidade)|ali[aá]s|corrigindo|(?:ou\s+)?melhor(?:\s+dizendo)?(?=\s*,)|quer\s+dizer|desculp\p{L}*(?:\s+me)?|me\s+expressei\s+mal|errei|troca(?:r)?\s+(?:a|o)\s+(?:cidade|produto)\s+(?:para|por)|(?:o\s+que\s+)?(?:eu\s+)?(?:s[oó]\s+)?(?:te\s+|lhe\s+)?(?:quis\s+dizer|disse|falei|pedi|(?:estou|estava)\s+(?:falando|pedindo|perguntando|me\s+referindo)|me\s+refiro|me\s+referia|perguntei)(?:\s+(?:foi|era|[eé]|de|d[oa]s?|a|ao|sobre|para|por|que)(?![\p{L}]))*|e\s+sim)(?![\p{L}])[\s,.:;!-]*/iu;

const MUDA_DE_ASSUNTO =
  /^(?:vamos\s+)?(?:agora\s+)?(?:[eé]\s+)?(?:mud(?:ando|ar|a|ei|e)\s+de\s+assunto|(?:esquec\p{L}*|deixa(?:\s+(?:isso|esse\s+assunto|essa\s+hist[oó]ria))?(?:\s+para\s+l[aá])?|larga|para\s+com|cancela\p{L}*|chega\s+de?)(?:\s+(?:esse|essa|isso|disso|desse|dessa|o|a|com|para\s+l[aá])(?:\s+(?:assunto|pesquisa|busca|hist[oó]ria))?)?(?=\s*[,.;!]|\s*$|\s+e\s|\s+agora)|(?:(?:eu\s+)?(?:quero|queria|gostaria\s+de|preciso(?:\s+de)?)\s+)?(?:(?:entender|saber|falar(?:\s+de)?|perguntar|ver|fazer)\s+)?(?:uma\s+)?outr[ao]\s+(?:coisa|assunto|pergunta|d[uú]vida)(?![\p{L}]))[\s,.:;!-]*/iu;

const TERMINACAO =
  "(?:a|e|o|ar|er|ir|em|am|as|es|asse|esse|isse|ando|endo|aria|eria|ou|eu|iu)?";
/** Verbos com que se PEDE uma informação (radical + qualquer flexão). */
const VERBO_DE_PEDIDO = new RegExp(
  `^(?:(?:indi(?:c|qu)|inform|list|mostr|cit|apresent|pesquis|procur|bus(?:c|qu)|encontr|localiz|levant|mape|descobr|descubr|ach|consult|trag|traz|troux|pass|dig|diz|diss|fal|recomend|suger|sugir|fornec|fornec|arranj|arrum|consig|consegu|mand|envi|separ|selecion|verifi(?:c|qu)|confer|confir|lev|olh|relacion|aponte|apont|pega|peg|puxa)${TERMINACAO}|saber|conhecer|de|da|dar|desse|ve|ver|veja|visse|faz|faca|fazer|fizesse|conta|conte)$`,
);
const PARECIDO_COM_PEDIDO = [
  "indique",
  "informe",
  "mostre",
  "pesquise",
  "procure",
  "busque",
  "liste",
];
const ehVerboDePedido = (p: string) =>
  VERBO_DE_PEDIDO.test(p) ||
  // A transcrição troca uma letra ("indigue").
  (p.length >= 6 &&
    PARECIDO_COM_PEDIDO.some((v) => v[0] === p[0] && distancia(p, v, 1) <= 1));

const QUER =
  /^(?:eu\s+)?(?:s[oó]\s+)?(?:quero|queria|quis|gostaria(?:\s+de)?|preciso(?:\s+de)?|precisava(?:\s+de)?|precisamos(?:\s+de)?|necessito(?:\s+de)?|desejo|procuro(?:\s+por)?|busco|(?:estou|estava|ando)\s+(?:precisando(?:\s+de)?|procurando(?:\s+por)?|buscando|querendo|atr[aá]s\s+de|[aà]\s+procura\s+de|interessad[oa]\s+em|em\s+busca\s+de))(?![\p{L}])[\s,]*/iu;
const VOCE =
  /^(?:(?:ser[aá]\s+)?que\s+)?(?:(?:voc[eê]|o\s+jardis|o\s+senhor)(?![\p{L}])[\s,]*)?(?:me\s+)?(?:(?:pode(?:ria|s)?|consegue|conseguiria|deve(?:ria)?|tem\s+que|precisa|d[aá]\s+para|tem\s+como|vai)(?![\p{L}])[\s,]*)?(?:que\s+)?/iu;
const COMPLEMENTO_DO_VERBO =
  /^(?:(?:a[ií]|logo|ent[aã]o|aqui(?:\s+mesmo)?|para\s+mim|para\s+(?:a\s+gente|n[oó]s)|me|novamente|de\s+novo|agora)(?![\p{L}])[\s,]*|(?:a|uma|essa|esta|outra|sua)\s+(?:busca|pesquisa|consulta|procura|olhada|lista|rela[cç][aã]o|levantamento|indica[cç][aã]o)(?![\p{L}])[\s,]*|um\s+levantamento(?![\p{L}])[\s,]*)/iu;
const LIGACAO =
  /^(?:e|de|do|da|dos|das|por|sobre|que|se|o\s+que|com)(?![\p{L}])[\s,]*/iu;
const ARTIGO =
  /^(?:os|as|o|a|uns|umas|um|uma|algum(?:a|as)?|alguns|todos\s+os|todas\s+as|mais|(?:bons|boas|bom|boa)(?=\s+\p{L}+))(?![\p{L}])[\s,]*/iu;
const NOMES_DE =
  /^(?:(?:os|as|o|a|uma|umas|uns|alguns|algumas)\s+)?(?:nomes?|lista|rela[cç][aã]o|contatos?|op[cç](?:[aã]o|[oõ]es)|indica[cç](?:[aã]o|[oõ]es)|sugest(?:[aã]o|[oõ]es)|informa[cç][oõ]es)(?:\s+e\s+\p{L}+|\s*,\s*\p{L}+(?:\s+e\s+\p{L}+)?)?\s+(?:de|do|da|dos|das|sobre)\s+/iu;
const INTERROGA =
  /^(?:(?:e\s+)?quais(?:\s+(?:s[aã]o|seriam))?(?:\s+(?:os|as))?|qual(?:\s+(?:[eé]|seria))?(?:\s+(?:o|a))?|quem\s+s[aã]o(?:\s+(?:os|as))?|que(?!\s+(?:horas?|dia|que)(?![\p{L}]))(?=\s+\p{L}{4,})|onde\s+(?:que\s+)?(?:eu\s+)?(?:(?:posso|consigo|d[aá]\s+para|[eé]\s+que|tem|h[aá]|existe|encontr\p{L}+|ach\p{L}+|acho|fica|ficam|est[aá]|est[aã]o)\s*)+|(?:(?:voc[eê]\s+)?(?:conhece|sabe\s+(?:de|onde\s+tem|se\s+tem))|tem|existem?|h[aá]|haveria|teria|ser[aá]\s+que\s+tem)(?=\s))(?![\p{L}])[\s,]*/iu;

const primeiraPalavra = (t: string) => /^[\s,]*([\p{L}-]+)/u.exec(t)?.[1] ?? "";

/** Tira a moldura ("eu quero que você me forneça os…") e diz se havia pedido ou pergunta. */
export function conteudoDoPedido(texto: string) {
  let t = texto.trim();
  let pediu = false;
  let perguntou =
    /\?\s*$/.test(t) ||
    /^(?:quem|onde|quanto|quando)\s+(?:(?:[eé]\s+)?que\s+)?\p{L}/iu.test(t);
  let verbo = false;
  for (let i = 0; i < 10; i++) {
    const antes = t;
    const querer = QUER.exec(t);
    if (querer) {
      t = t.slice(querer[0].length);
      pediu = true;
    }
    const voce = VOCE.exec(t)?.[0] ?? "";
    const resto = t.slice(voce.length).replace(/^me\s+/i, "");
    const p = dobrar(primeiraPalavra(resto));
    if (
      p &&
      ehVerboDePedido(p) &&
      (voce || querer || verbo || i === 0 || pediu)
    ) {
      const depois = resto.replace(/^[\s,]*[\p{L}-]+[\s,]*/u, "");
      // "Da" e "de" só são verbos depois de "me"/"você" ("me dá", "que você me dê").
      if (/^(?:de|da)$/.test(p) && !voce && !/^me\s/i.test(t)) {
        if (t === antes) break;
      } else {
        t = depois;
        pediu = verbo = true;
        for (let k = 0; k < 4; k++) t = t.replace(COMPLEMENTO_DO_VERBO, "");
      }
    } else if (/^(?:que\s+)?voc[eê]/i.test(voce) && pediu) {
      t = resto;
    }
    const nomes = NOMES_DE.exec(t);
    if (nomes) {
      t = t.slice(nomes[0].length);
      pediu = true;
    }
    const pergunta = INTERROGA.exec(t);
    if (pergunta) {
      t = t.slice(pergunta[0].length);
      perguntou = true;
    }
    if (pediu || perguntou || verbo) t = t.replace(LIGACAO, "");
    t = t.replace(ARTIGO, "").replace(/^[\s,.:;-]+/, "");
    if (t === antes) break;
  }
  return {
    conteudo: t.replace(/[\s,.;:?!]+$/, "").trim(),
    pediu,
    perguntou,
    verbo,
  };
}

// ---- 3. o que a mensagem NÃO é -----------------------------------------------------------------------

const REGISTROS_PROPRIOS =
  /\b(cadastr(?:ad|ei|ou|amos)\w*|registr(?:ad|ei|ou|amos)\w*|registros d[oa]s? (?:jardis|empresas?|meus?|minhas?|nossos?|nossas?)|anot(?:ad|ei|ou)\w*)\b|\bna (?:sua |tua )?memoria\b|\bmemoria do jardis\b|\b(?:meus?|minhas?|nossos?|nossas?) (?!signo)(?:\w+ ){0,2}?(?:fornecedor\w*|distribuidor\w*|clientes?|produtos?|catalogo|compras?|pedidos?|estoque|contatos?|contratos?|reuni\w*|agenda|despesas?|contas?|empresas?|cotac\w*|preferenc\w*)\b|(?<!onde (?:e )?(?:que )?)\b(?:eu|nos|a gente) (?:ja )?(?:temos|tenho|tem|compr\w+|contrat\w+)\b|\b(?:que|quais|quanto|quantos|quantas) (?:\w+ )?(?:temos|tenho|compramos|comprei|paguei|pagamos|devo)\b/;
/** Só existem na relação de uma empresa com quem fornece a ela. */
const CONDICAO_COMERCIAL =
  /\b(?:prazo de entrega|pedido minimo|condic\w+ de pagamento) (?:d[oae]s?|com)(?: \w+)? (?:fornecedor|distribuidor|fabricante)/;
export const NA_INTERNET =
  /\b(na internet|na web|no google|online|em sites?|nas noticias|na rede|com (?:as |os )?(?:fontes|links|referencias)|cite (?:as )?fontes)\b/;
const EXIGE_TAREFA =
  /\btarefas?\b|\b(?:segundo|2o) plano\b|\b(?:o|ao|pelo|um) agente\b/;
const PEDE_PARA_CRIAR =
  /\b(?:cri\w*|abr\w*|faz\w*|fac\w*|coloc\w*|bot\w*|deix\w*|rod\w*|execut\w*|mand\w*|pass\w*|pec\w*|ped\w*|quero|queria|us\w*|pesquis\w*|procur\w*|bus[cq]\w*|transform\w*|agend\w*|inici\w*|gere|gerar|pode)\b/;

/** Pedido EXPLÍCITO de trabalho em segundo plano ("não crie tarefa" não é um). */
export function pedeTarefa(texto: string) {
  const t = dobrar(texto).replace(
    /\b(?:nao|sem|nem)\b[^,.;!?]{0,40}?(?:\btarefas?\b|\bsegundo plano\b|\bagente\b)/g,
    " ",
  );
  return EXIGE_TAREFA.test(t) && PEDE_PARA_CRIAR.test(t);
}

const CONVERSA_SOCIAL =
  /^(?:(?:muito\s+)?obrigad[oa]|valeu|ok(?:ay)?|certo|beleza|entendi|legal|otimo|perfeito|show|bom dia|boa tarde|boa noite|tchau|ate (?:logo|mais)|tudo bem|oi|ola|sim|nao|isso|jardis)(?:\s+(?:jardis|mesmo|entao|muito|obrigad[oa]|valeu|por enquanto|com voce|e voce|por|pela|pelo|ajuda|ai))*$/;
const CONSELHO =
  /\b(o que (?:voce )?(?:acha|pensa|recomenda fazer|me aconselha)|sua opiniao|opinioes? (?:sobre|a respeito)|vale (?:mais )?a pena|(?:eu )?(?:devo|deveria)\b|aconselh\w*|e uma boa ideia|voce (?:acha|prefere|gosta))/;
const EXPLICACAO =
  /^(?:me\s+)?(?:expli\w+|ensin\w+|o que (?:e|sao|significa\w*|quer dizer)\b|como (?:e que )?(?:funciona\w*|se|faco|fazer|eu|posso|devo|surg\w+|nasc\w+)\b|por ?que\b|porque\b|para que serve|defin\w+|qual (?:e )?(?:a )?(?:diferenca|historia|origem|importancia|vantagem|funcao|capital)|quais (?:sao )?(?:as )?(?:diferencas|vantagens|desvantagens)|quem (?:foi|inventou|descobriu|escreveu|pintou|criou)|(?:e )?(?:verdade|possivel|certo|normal|facil|dificil|preciso|necessario|melhor|bom|ruim|permitido|obrigatorio) (?:que|aprender|\w+[aei]r)\b|resum\w+|me (?:fala|fale|conta|conte) (?:um pouco )?(?:sobre|da|do|uma?)\b|uma? curiosidade)/;
export const CONTEUDO_A_PRODUZIR =
  /^(?:(?:voce )?(?:pode|consegue|poderia) )?(?:me )?(?:escrev\w+|fa[cz]\w* (?:um |uns |umas? )?(?:vers\w+|rima\w*)|redij\w+|redig\w+|traduz\w*|poema|compo\w+|revis\w+|corrij\w+ (?:o|esse|este) texto|(?:cri|ger|mont|elabor|prepar|faz|fac|bol|desenh)\w* (?:para mim )?(?:(?:um|uma|o|a|uns|umas) )?(?:\w+ )?(?:textos?|poema|poesia|roteiro|plano|planilha|e-?mail|mensagem|legenda|post|rotina|carta|resumo|lista de (?:compras|tarefas|verificacao)|checklist|cronograma|receita|discurso|convite|historia|proposta|anuncio|slogan|cardapio|treino|frase|nome)|(?:me )?ajud\w+ (?:a|com|em|no|na) (?!encontrar|achar|procurar|buscar|localizar|pesquisar|descobrir))/;
/** Relato do que o usuário fez, vive ou pretende: não é pedido. */
const RELATO =
  /\b(?!(?:lei|rei|sei|direi|hei|farei|vei)\b)\w{3,}ei\b|\b(fui|fiz|vi|tive|estive|vendi|perdi|conheci|recebi|sai|moro|morava|trabalho|trabalhava|estudo|nasci|visitamos|compramos|estamos|fomos|vou|vamos|minha|meu|minhas|meus|me ligou|me mandou|me chamou)\b/;
/** Intenção própria: "quero abrir uma distribuidora", "penso em morar em Contagem". */
const INTENCAO_PROPRIA =
  /^(?:abrir|montar|morar|viajar|mudar|vender|trabalhar|aprender|entender|criar|ser|virar|fundar|lancar|investir|estudar|parar|comecar|dormir|descansar|conversar|falar|desabafar|brincar|jogar)\b|\b(?:penso|pensando|pretendo|planejo|sonho) em\b/;
const AFIRMA =
  /^(?:(?:o|a|os|as|meu|minha|esse|essa|este|esta|aquele|aquela)\s+)?[\p{L}\s]{0,60}?(?<!\p{L})(?<!que\s)(?<!quais\s)(?<!onde\s)(?:é|s[aã]o|foi|era|fica|vende|fornece|entrega|fechou|abriu|ligou|chegou|atrasou|mandou|subiu|aumentou|disse|falou)(?!\p{L})(?!\s+as?\s+cidades?)/iu;

// ---- 4. sinais de informação pública -------------------------------------------------------------------

const ATRIBUTO =
  /^(?:telefones?|celular|sites?|endere[cç]os?|e-?mails?|whatsapp|hor[aá]rios?(?:\s+de\s+funcionamento)?|localiza[cç][aã]o|contatos?|pre[cç]os?|valor(?:es)?|cnpj|instagram|avalia[cç](?:[aã]o|[oõ]es))(?![\p{L}])/iu;
const INFORMACAO_ATUAL =
  /\b(hoje|agora|atualmente|neste momento|nesse momento|ultim[ao]s?|noticias?|recentes?|recentemente|(?:esta|essa|nesta|nessa) semana|(?:este|esse|neste|nesse) (?:mes|ano)|ontem|amanha|cotacao|previsao do tempo|placar|resultado do jogo|lancad[oa]s?|lancamento|ainda (?:existe|funciona|esta)|em 20[2-9]\d|mais nov[oa]s?|versao mais|vai chover)\b/;
/** "agora" no começo só liga as frases; "quando abrem…?" pergunta por algo marcado. */
const ATUAL = (n: string) =>
  INFORMACAO_ATUAL.test(n.replace(/^(?:e )?agora\b/, "")) ||
  /^(?:e )?quando (?:e|vai|vao|sera|serao|abre\w*|comeca\w*|sai\w*|termina\w*|acontece\w*|encerra\w*|acaba\w*)\b/.test(
    n,
  );
const HORARIO =
  /\b(?:que horas|a que horas|ate que horas|horarios?)\b(?! sao\b)|\b(?:abre|fecha|funciona|esta (?:aberto|aberta|fechado|fechada|funcionando))m?\b(?=.*\b(?:hoje|domingos?|sabados?|segunda|feriados?|agora|noite|cedo|tarde|horas?|horario|aberto|amanha|fim de semana)\b)/;
const DADO_PUBLICO =
  /\b(telefones?|sites?|enderecos?|e-?mails?|whatsapp|localizacao|onde (?:fica|ficam|comprar|encontrar|achar)|cnpj)\b/;
const PRECO =
  /\b(?:quanto (?:custa\w*|esta|sai|fica|e|paga|cobra\w*)|precos? (?:medio )?(?:de|do|da|dos|das|para)|valor (?:medio )?(?:de|do|da|dos|das))\b/;
const QUEM_OFERECE =
  /^(?:quem(?:\s+que)?|alguem que|empresas? que|lojas? que|(?:um )?lugar(?:es)? que|onde)\s+(?:(?:[eé]\s+)?que\s+)?(?:(?:eu|a\s+gente|posso|consigo|d[aá]\s+para|se)\s+)*(?:vend\p{L}*|fornec\p{L}*|distribu\p{L}*|revend\p{L}*|fabric\p{L}*|produz\p{L}*|faz(?:em)?|faça|conserta\p{L}*|alug\p{L}*|trabalh\p{L}*\s+com|compr(?:o|ar)|encontr\p{L}*|ach\p{L}*)\s+(?:um |uma |uns |umas |o |a |os |as )?/iu;
const PERTO =
  /\b(?:perto|proxim[oa]s? (?:a|ao|de|daqui|da|do|mim)|por aqui|aqui perto|aqui (?:na|em) (?:regiao|cidade)|na minha (?:cidade|regiao)|nas redondezas|pertinho|no meu bairro)\b/;

// ---- 5. partes do pedido ----------------------------------------------------------------------------------

const VAZIA: Omit<Busca, "quem"> = {
  produto: null,
  itens: [],
  finalidade: null,
  restricoes: [],
  lugares: [],
};

const limparNucleo = (t: string) =>
  semPausas(t)
    // "museus que eu posso visitar", "lojas onde eu consigo comprar"
    .replace(
      /\s+(?:que\s+|onde\s+)?(?:eu|a\s+gente|se)\s+(?:posso|consigo|possa|pode|consiga)\s+(?:visitar|ir|conhecer|comprar|encontrar|achar|ver)(?![\p{L}])/iu,
      "",
    )
    .replace(
      /\s+(?:que\s+)?(?:tem|t[eê]m|existem?|h[aá]|ficam?|est[aã]o)(?:\s+(?:a[ií]|l[aá]|por\s+l[aá]))?\s*$/iu,
      "",
    )
    .replace(
      /\s+(?:l[aá]|a[ií]|que|e|de|em|no|na|para|com|tamb[eé]m)\s*$/iu,
      "",
    )
    .replace(/[\s,.;:?!]+$/, "")
    .trim();

/** "buffet infantil em Osasco pra fazer o aniversário da menina": o porquê não entra na busca. */
const MOTIVO =
  /(?:[\s,]+(?:[eé]\s+)?para\s+(?:eu\s+)?(?:\p{L}+[aei]r\s|(?:o|a|um|uma)\s+(?:meu|minha)\s).*|[\s,]+(?:porque|porqu[eê]|pois|j[aá]\s+que|que\s+[eé]\s+para)\s.*|\s*,\s*(?:eu\s+)?(?:vou|preciso|tenho\s+que|estou)\s.*)$/iu;
const semMotivo = (t: string) => {
  const motivo = MOTIVO.exec(t);
  if (!motivo || !motivo.index || finalidadeCitada(t)) return t;
  // "Museus para visitar em Ouro Preto", "…, vê em Barueri": o lugar faz parte do pedido.
  return lugaresCitados(motivo[0]).lugares.length
    ? t
    : t.slice(0, motivo.index);
};

/** "museus", "distribuidores de pneus de carro", "quem vende cimento no atacado" → partes. null = sem assunto. */
export function lerPedido(conteudo: string, uf?: string | null): Busca | null {
  const semEmpresa = semEmpresaPropria(conteudo);
  const finalidade = finalidadeCitada(semEmpresa);
  const { lugares, resto } = lugaresCitados(semEmpresa, uf);
  let t = limparNucleo(resto);
  const restricoes: string[] = [];
  // "no atacado", "24 horas", "com café da manhã" depois do assunto continuam no texto; "que vendem…" também.
  const oferece = QUEM_OFERECE.exec(t);
  if (oferece && !/^onde/i.test(t))
    t = `fornecedores de ${t.slice(oferece[0].length)}`;
  else if (oferece && /compr|encontr|ach/i.test(oferece[0]))
    t = `lojas de ${t.slice(oferece[0].length)}`;
  // "Eu quero distribuidoras de ração": o assunto começa em QUEM se procura.
  const tipo = FORNECIMENTO.exec(t);
  if (
    tipo &&
    tipo.index > 0 &&
    tipo.index < 40 &&
    /(?:es|s)$/i.test(tipo[0]) &&
    (!/\s(?:de|para|que)\s/i.test(t.slice(0, tipo.index)) ||
      // "O telefone de atacadistas…": os contatos já vêm com cada empresa.
      new RegExp(`${ATRIBUTO.source}\\s+d[aeo]s?\\s+$`, "iu").test(
        t.slice(0, tipo.index),
      ))
  )
    t = t.slice(
      /^[\p{L}]+\s*(?:,|e)\s*$/iu.test(t.slice(0, tipo.index)) &&
        FORNECIMENTO.test(t.slice(0, tipo.index))
        ? 0
        : tipo.index,
    );
  if (finalidade)
    t = t
      .replace(
        /\s+(?:para|de)\s+(?:a\s+)?(?:revenda|revender|uso|consumo|vender|minha|nossa)\b.*$/i,
        "",
      )
      .trim();
  t = limparNucleo(t);
  if (!t || !palavras(t).length) return null;
  const m =
    /^((?:\S+)(?:\s*,\s*\S+|\s+\S+)?)\s+(?:de|do|da|dos|das)\s+(.+)$/iu.exec(t);
  return {
    quem: (m ? m[1]! : t).replace(/\s*,\s*/g, " e ").slice(0, 80),
    produto: m ? semPausas(m[2]!).slice(0, 80) : null,
    itens: [],
    finalidade,
    restricoes,
    lugares,
  };
}

/** "…para a Nooo": a finalidade interna não sai na busca nem vai ao provedor. */
export function semEmpresaPropria(texto: string) {
  const partes = texto.split(
    /(?=\s+(?:para|pra|pro|pela|pelo)\s+(?:a\s+|o\s+)?\p{Lu}?[\p{L}]+)/u,
  );
  return partes
    .map((p) => {
      const m =
        /^\s+(?:para|pra|pro|pela|pelo)\s+(?:a\s+|o\s+)?([\p{L}]+)/u.exec(p);
      return m && citaEmpresaPropria(m[1]!) ? p.slice(m[0].length) : p;
    })
    .join("");
}

/** Consoantes que soam: "pneus", "pnews" e "opiniões" → "pns". */
const esqueleto = (t: string) =>
  normalizar(t)
    .replace(/ph/g, "f")
    .replace(/[ck]|qu?/g, "k")
    .replace(/[zx]|ss/g, "s")
    .replace(/m\b/g, "n")
    .replace(/[^bdfgjklmnprstv]/g, "")
    .replace(/(.)\1+/g, "$1");

// ---- 6. decisão ---------------------------------------------------------------------------------------------

const SO_LUGAR =
  /^(?:jardis|agora|tambem|entao|sim|so|somente|apenas|la|ai|aqui|e|o|a|os|as|na|no|em|de|para|por|mesmo|pode|ser|procur\w*|pesquis\w*|busc\w*|busqu\w*|tent\w*|ve|ver|veja|olh\w*|cidade|cidades|muda|mude|troca|troque|era|eu|quero|queria|faz\w*|fac\w*|vez|dessa|desta|ha|tem|tambem|nao|opcoes|alguma?|algo|outras?|regiao|toda|todo|estado|ampli\w*)$/;
const SO_REPETE =
  /^(?:jardis|agora|entao|sim|so|aqui|mesmo|nessa?|nesta?|essa|esta|isso|deles?|logo|novamente|novo|de|a|e|o|uma?|outra|vez|busca|pesquisa|conversa|chat|internet|na|web|google|por|favor|para|mim|me|voce|pode|poderia|consegue|eu|quero|que|tent\w*|repet\w*|refaz\w*|refac\w*|continu\w*|deveria|deu|erro|falhou|travou|consegue|ver|nao|crie|criar|abra|abrir|tarefas?|sem|ja|ainda|resultado|resultados|cade|vai|ai|la|ok|denovo)$/;
const PEDE_REPETICAO =
  /\b(?:busca|pesquisa|pesquis\w*|procur\w*|busqu\w*|buscar|tent\w*|repet\w*|refaz\w*|refac\w*|de novo|novamente|outra vez|consegue)\b/;
const OUTRA_CIDADE =
  /\b(?:n?aquela|n?a|d?aquela|para|na)\s+(?:outra(?:\s+cidade)?|(?:primeira|anterior|mesma de antes)\s+cidade)(?=\s*(?:$|que\b|la\b|tambem\b|agora\b|por\b))|\bcidade (?:anterior|de antes)\b/;
const AOS_RESULTADOS =
  /\b(?:dess[ea]s|dest[ea]s|del[ea]s|ess[ea]s|eles|elas|dos que|das que|daquel[ea]s|entre (?:eles|elas|esses|essas)|os resultados?|a lista|que (?:voce|vc) (?:encontrou|achou|listou|mostrou|trouxe|passou|falou|me deu|citou))\b/;
const UM_DOS_RESULTADOS =
  /\b(?:del[ea]|dess[ea]|dest[ea]|nel[ea]|(?:o|a) (?:primeir[oa]|segund[oa]|terceir[oa]|ultim[oa])(?=\s*$|\s+(?:del\w+|dess\w+|tem|fica|e|da lista)\b))\b/;
/** Reorganizar o que já foi mostrado: só nomes, resumo, tabela, ordem, quantidade. */
const REORGANIZA =
  /\b(?:(?:so|somente|apenas) (?:os |as |o |a )?(?:nomes?|telefones?|enderecos?|sites?|contatos?|primeir\w+|\w+ primeir\w+)|resum\w*|em (?:uma )?(?:tabela|lista|topicos|ordem)|numa (?:tabela|lista)|organiz\w*|orden\w*|repet\w* (?:a lista|os nomes|o que)|mais curt\w*|quant[oa]s (?:sao|foram|voce)|ordem alfabetica)\b/;
const DADO_JA_MOSTRADO =
  /\b(?:telefones?|celular|sites?|enderecos?|e-?mails?|whatsapp|contatos?|nomes?|bairros?|fontes?|links?)\b/;
const RESTRINGE =
  /^(?:(?:agora|ent[aã]o|e)\s+)?(?:(?:s[oó]|somente|apenas|de\s+prefer[eê]ncia|prefiro|preferencialmente|mas|tem\s+que\s+ser|t[eê]m\s+que\s+ser|precisa\s+ser|que\s+seja[m]?|(?:tem|t[eê]m|precisa[m]?)(?:\s+(?:que|de))?(?=\s+\p{L}+[aei]r(?![\p{L}])))(?![\p{L}])[\s,]*)+/iu;
const CONDICAO =
  /^(?:(?:(?:os|as|aquel[ea]s|algum(?:a|as)?|alguns|lugares|empresas|uns|umas)\s+)?que\s+|com\s+|sem\s+|perto\s+d|(?:o|a|os|as)\s+(?:mais|menos|melhores?|piores?)\s+|mais\s+(?:barat|pert|pr[oó]xim|cent|nov|cont)|at[eé]\s+r?\$?\s*\d|abaixo\s+de|acima\s+de|(?:no|na|nos|nas|aos?|de|[aà]s?|durante|depois|antes)\s+)/iu;
const TEMPORAL =
  /^(?:(?:no|na|nos|nas|aos?|de|[aà]s?|em)\s+)?(?:domingos?|s[aá]bados?|segundas?|ter[cç]as?|quartas?|quintas?|sextas?|feriados?|fim\s+de\s+semana|fins\s+de\s+semana|dias?\s+[uú]te\p{L}+|noite|manh[aã]|tarde|madrugada|hoje|amanh[aã]|natal|carnaval)(?![\p{L}])/iu;
const TROCA =
  /^(.{2,60}?)[\s,]+(?:e\s+)?(?:n[aã]o|em\s+vez\s+de|no\s+lugar\s+de|ao\s+inv[eé]s\s+de)\s+(?:(?:[eé]|de|o|a|os|as)\s+)?(.{2,50})$/iu;
const TROCA_INVERSA =
  /^n[aã]o\s+(?:(?:[eé]|quero|era|foi|falei|de|o|a|os|as)\s+)*(.{2,50}?)[\s,.]+(?:(?:e\s+)?sim\s+|mas\s+(?:sim\s+)?|(?:n[aã]o\s+)?[eé]\s+|(?:eu\s+)?(?:quero|era|quis\s+dizer|falei|disse)\s+)+(?:(?:de|o|a|os|as|em|no|na)\s+)?(.{2,60})$/iu;
/** "Feno não, silagem"; "Contagem não, é em Vespasiano". */
const TROCA_NEGADA =
  /^(?:de\s+|em\s+)?(.{1,40}?[^\s,])\s+n[aã]o[\s,.]+(?:(?:me\s+enganei|errei|desculpa)[\s,.]+)?(?:(?:[eé]|era|quero|eu\s+quero|foi)\s+)*(?:(?:de|o|a|os|as|em|no|na)\s+)?(.{2,60})$/iu;
/** "Troca telha por tijolo"; "em vez de Itu coloca Tatuí". */
const TROCA_PEDIDA =
  /^(?:e\s+)?(?:(?:troc|mud|substitu)\p{L}*\s+(?:(?:de|o|a|os|as)\s+)?(.{2,40}?)\s+(?:por|para|pelo|pela)\s+|(?:em\s+vez|no\s+lugar|ao\s+inv[eé]s)\s+d[eoa]s?\s+(.{2,40}?)[\s,]+(?:coloc\p{L}*|p[oõ]e|bot\p{L}*|us\p{L}*|v[eê]|procur\p{L}*|quero|[eé]|faz)\s+)(?:(?:de|o|a|os|as|em)\s+)?(.{2,60})$/iu;
const FALA_COMUM =
  /\b(?:vejo|depois (?:eu|a gente)|obrigad\w*|valeu|tchau|gost\w*|acho|legal|entendi|comprei|fui|rs|kk\w*)\b/;

const mesmoTipo = (a: string, b: string) =>
  (FORNECIMENTO.test(a) && FORNECIMENTO.test(b)) ||
  palavras(a)[0]?.slice(0, 5) === palavras(b)[0]?.slice(0, 5);
const curto = (t: string, n: number) =>
  t.split(/\s+/).filter(Boolean).length <= n;
const semVerbo = (t: string) =>
  !/(?<![\p{L}])(?:é|s[aã]o|foi|est[aá]|est[aã]o|tenho|temos|vou|fui|quer|acho|gost\p{L}+|\p{L}{3,}(?:ei|ou|aram|eram|iram|amos))(?![\p{L}])/iu.test(
    lugaresCitados(t).resto,
  );

function soMolduraDeLugar(texto: string) {
  return normalizar(texto)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .every((p) => SO_LUGAR.test(p));
}

/** A mensagem só diz o lugar ("agora em Betim", "então em Santa Luzia"). */
function soLugar(fala: string, uf?: string | null) {
  const { lugares, resto } = lugaresCitados(fala, uf);
  return lugares.length > 0 && soMolduraDeLugar(resto);
}

const NOME_FINAL = String.raw`\s+([\p{L}'’-]+(?:\s+[\p{L}'’-]+){0,4})[.!?]*$`;
const CIDADE_DITA = new RegExp(
  String.raw`\b(?:cidade|munic[ií]pio)\s+(?:de|da|do)${NOME_FINAL}`,
  "iu",
);
const EM_LUGAR = new RegExp(String.raw`\bem${NOME_FINAL}`, "iu");
const NOME_PROPRIO =
  /^\p{Lu}[\p{L}'’-]+(?:\s+(?:d[aeo]s?|\p{Lu}[\p{L}'’-]+))*$/u;

/** Na troca de cidade, uma grafia incerta não pode substituir o produto. */
function corrigirLocalidade(
  fala: string,
  busca: Busca,
  correcao: boolean,
): DecisaoTurno | null {
  const trecho = fala.replace(
    /,?\s+(?:eu\s+)?(?:falei|disse)\s+errado[.!?]*$/iu,
    "",
  );
  const uf = busca.lugares[0]?.uf;
  if (trecho !== fala && soLugar(trecho, uf)) {
    const { lugares } = lugaresCitados(trecho, uf);
    return pesquisaDe({ ...busca, lugares }, "correcao");
  }

  // Sem conteúdo novo além do lugar. Nomes exatos e listas seguem o fluxo habitual.
  const alvo = CIDADE_DITA.exec(trecho) ?? EM_LUGAR.exec(trecho);
  if (!alvo || !soMolduraDeLugar(trecho.slice(0, alvo.index))) return null;
  const nome = alvo[1]!;
  const cidadeExplicita = CIDADE_DITA.test(trecho);
  if (!cidadeExplicita && !correcao && trecho === fala) return null;
  if (municipiosChamados(nome).length || soLugar(trecho, uf)) return null;
  // "Em breve", "em geral": expressão comum, não cidade mal grafada.
  if (!cidadeExplicita && naoEhLugar(nome)) return null;

  // Antes dos lugares citados: em "Ribeirão das Nevis" só "Ribeirão" (PE) é município.
  const candidato = municipioParecido(nome);
  if (candidato && municipiosChamados(candidato.nome).length === 1) {
    const nova = { ...busca, lugares: [{ ...candidato, ampla: false }] };
    if (
      busca.lugares.length &&
      busca.lugares.every((l) => l.uf === candidato.uf)
    )
      return pesquisaDe(nova, "correcao");
    return {
      acao: "esclarecer",
      relacao: "correcao",
      pergunta: `Você quis dizer ${descreverBusca(nova)}?`,
      pendente: { tipo: "confirmar", busca: nova },
    };
  }
  if (lugaresCitados(trecho, uf).lugares.length) return null;
  const composto = /\s/.test(nome);
  if (composto && !NOME_PROPRIO.test(nome)) return null;
  // "em tabela" e outras instruções de formato continuam com o interpretador.
  if (!cidadeExplicita && !/^\p{Lu}\p{Ll}/u.test(nome)) return null;
  return {
    acao: "esclarecer",
    relacao: "correcao",
    pergunta: "Qual é a cidade e o estado?",
    pendente: { tipo: "cidade", busca },
  };
}

const QUE_EU_QUIS =
  /\s+que\s+(?:eu\s+)?(?:quero|quis|queria|falei|disse|estou|estava|pedi)(?:\s+(?:dizer|saber|falar|falando|ver|procurando))?\s*$/iu;
const citaRadical = (b: Busca, t: string) => {
  const doPedido = palavras(descreverBusca(b)).map((p) => p.slice(0, 5));
  return palavras(t).some(
    (p) => p.length > 3 && doPedido.includes(p.slice(0, 5)),
  );
};
const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** O trecho fala de algo que está no pedido em andamento (produto ou cidade)? */
const citaDoPedido = (b: Busca, t: string) => {
  const doPedido = palavras(descreverBusca(b));
  return palavras(t).some((p) => doPedido.includes(p));
};

/** A resposta a um lugar, uma restrição, uma correção…: o que muda no pedido em andamento. null = não é dele. */
function atualizar(
  fala: string,
  c: ReturnType<typeof conteudoDoPedido>,
  anterior: BuscaAnterior,
  correcao: boolean,
): DecisaoTurno | null {
  const b = anterior.busca;
  const uf = b.lugares[0]?.uf;
  const n = normalizar(fala);
  const temResultados =
    anterior.execucao === "concluida" || anterior.execucao === undefined;
  const relacao: Relacao = correcao ? "correcao" : "continuacao";
  const buscar = (nova: Busca, rel: Relacao = relacao): DecisaoTurno => ({
    acao: "pesquisa",
    busca: nova,
    consulta: descreverBusca(nova),
    relacao: rel,
    firme: true,
  });
  const reusar: DecisaoTurno = {
    acao: "modelo",
    relacao: "reuso",
    podePedirPesquisa: true,
  };

  const { lugares, resto } = lugaresCitados(fala, uf);

  // "É a Santa Luzia do Maranhão": a mesma cidade, em outro estado.
  const atual = b.lugares.find((l) => dobrar(fala).includes(dobrar(l.nome)));
  if (atual && curto(fala, 12)) {
    const depois = fala.slice(
      dobrar(fala).indexOf(dobrar(atual.nome)) + atual.nome.length,
    );
    const estado = lugaresCitados(depois).lugares[0];
    if (
      /^\s*(?:,\s*)?(?:d[oea]|em|no|na)\s/i.test(depois) &&
      estado?.ampla &&
      estado.uf &&
      estado.uf !== atual.uf
    )
      return buscar(
        { ...b, lugares: [{ nome: atual.nome, uf: estado.uf, ampla: false }] },
        "correcao",
      );
  }
  // Só o lugar: "e em Betim?", "na verdade, em Betim", "então em Santa Luzia", "também em Contagem".
  if (soLugar(fala, uf)) return buscar({ ...b, lugares });
  if (
    lugares.length &&
    !c.pediu &&
    /^(?:e\s+|agora\s+|ent[aã]o\s+)*(?:em|no|na|l[aá]\s+em)\s/iu.test(fala)
  ) {
    const extra = limparFala(resto)
      .replace(/^(?:e|tamb[eé]m|agora|\s|,)+/iu, "")
      .replace(/[\s,.?!]+$/, "");
    const novas = palavras(extra).filter(
      (p) =>
        !palavras(descreverBusca(b)).some(
          (x) => x.slice(0, 4) === p.slice(0, 4),
        ),
    );
    if (curto(extra, 8) && semVerbo(extra))
      return buscar({
        ...(novas.length ? somar(b, extra) : b),
        lugares,
      });
  }
  if (OUTRA_CIDADE.test(n) && curto(fala, 10)) {
    const atuais = new Set(b.lugares.map((l) => l.nome));
    const outra = (anterior.lugaresCitados ?? []).findLast(
      (l) => !atuais.has(l.nome),
    );
    return outra
      ? buscar({ ...b, lugares: [outra] })
      : {
          acao: "esclarecer",
          pergunta: "Qual é a outra cidade?",
          pendente: { tipo: "cidade", busca: b },
          relacao,
        };
  }
  // "Faça a busca", "tenta de novo": o mesmo pedido, na conversa.
  if (
    PEDE_REPETICAO.test(n) &&
    n
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .every((p) => SO_REPETE.test(p) || ehVerboDePedido(p))
  )
    return buscar(b, "repeticao");

  // Sobre os resultados já mostrados.
  const deles = AOS_RESULTADOS.test(n);
  if (REORGANIZA.test(n) && curto(fala, 14) && !lugares.length)
    return temResultados ? reusar : buscar(b, "repeticao");
  if (deles && DADO_JA_MOSTRADO.test(n) && temResultados && !lugares.length)
    return reusar;

  // "É areia e não cimento", "não é cimento, é areia".
  const troca = TROCA.exec(c.conteudo) ?? TROCA.exec(fala);
  const inversa = TROCA_INVERSA.exec(fala);
  const pedida = TROCA_PEDIDA.exec(fala);
  const negada = TROCA_NEGADA.exec(fala);
  const [entra, sai] = pedida
    ? [pedida[3]!, (pedida[1] ?? pedida[2])!]
    : negada && citaDoPedido(b, negada[1]!)
      ? [negada[2]!, negada[1]!]
      : inversa
        ? [inversa[2]!, inversa[1]!]
        : troca
          ? [troca[1]!, troca[2]!]
          : [null, null];
  if (entra && sai) {
    const limpo = conteudoDoPedido(
      entra.replace(/^(?:[eé]|de)\s+/i, "").replace(QUE_EU_QUIS, ""),
    ).conteudo;
    const dosDois = palavras(descreverBusca(b));
    const trocaLugar = lugaresCitados(`em ${limpo.replace(/^em\s+/i, "")}`, uf);
    const saiLugar = b.lugares.some((l) =>
      dobrar(sai).includes(dobrar(l.nome)),
    );
    if (saiLugar)
      return buscar(
        {
          ...b,
          lugares:
            trocaLugar.lugares.length && !trocaLugar.resto
              ? trocaLugar.lugares
              : [{ nome: comoNome(limpo), uf: null, ampla: false }],
        },
        "correcao",
      );
    // "É de moto, não de caminhão": troca só o detalhe.
    const campoDoDetalhe = (["produto", "quem"] as const).find((k) =>
      new RegExp(`\\s(?:de|para)\\s+${escapar(dobrar(sai))}`).test(
        dobrar(b[k] ?? ""),
      ),
    );
    if (
      limpo &&
      campoDoDetalhe &&
      curto(limpo, 4) &&
      !FORNECIMENTO.test(b[campoDoDetalhe]!.split(/\s/)[0]!)
    ) {
      const atual = b[campoDoDetalhe]!;
      const onde = dobrar(atual).lastIndexOf(dobrar(sai));
      return buscar(
        {
          ...b,
          [campoDoDetalhe]: `${atual.slice(0, onde)}${limpo}${atual.slice(onde + sai.length)}`,
          itens: [],
        },
        "correcao",
      );
    }
    // "Janeiro não, fevereiro"; "não é ração, é gaiola": a palavra trocada é só uma parte do que foi pedido.
    const parte = (["produto", "quem"] as const).find((k) =>
      dobrar(b[k] ?? "").includes(dobrar(sai)),
    );
    if (
      limpo &&
      parte &&
      dobrar(sai).length < b[parte]!.length &&
      curto(limpo, 2) &&
      !trocaLugar.lugares.length
    ) {
      const atual = b[parte]!;
      const onde = dobrar(atual).indexOf(dobrar(sai));
      return buscar(
        {
          ...b,
          [parte]: `${atual.slice(0, onde)}${limpo}${atual.slice(onde + sai.length)}`,
          itens: [],
        },
        "correcao",
      );
    }
    if (limpo && palavras(sai).some((p) => dosDois.includes(p))) {
      const p = lerPedido(limpo, uf);
      if (p) return buscar(trocarAssunto(b, p), "correcao");
    }
  }

  // Finalidade e itens: "quero comprar para revender", "seria placa-mãe, HD e memória".
  const semLugar = lugares.length ? resto : fala;
  const finalidade = finalidadeCitada(semLugar);
  const citado = FORNECIMENTO.exec(c.conteudo);
  // "Quero comprar para revender, por isso preciso de distribuidores de informática": o mesmo pedido, agora
  // com o porquê.
  const repetido =
    citado &&
    lerPedido(
      conteudoDoPedido(fala.slice(dobrar(fala).indexOf(dobrar(citado[0]))))
        .conteudo,
      uf,
    );
  if (
    finalidade &&
    repetido &&
    !c.perguntou &&
    mesmoTipo(repetido.quem, b.quem) &&
    palavras(repetido.produto ?? "").every((x) =>
      palavras(`${b.produto} ${b.itens.join(" ")}`).includes(x),
    )
  )
    return buscar({
      ...b,
      finalidade,
      lugares: lugares.length ? lugares : b.lugares,
    });
  if (
    !citado &&
    !c.perguntou &&
    (finalidade || FORNECIMENTO.test(b.quem)) &&
    !FALA_COMUM.test(n)
  ) {
    const lista = finalidade
      ? itemComprado(semLugar)
      : FORNECIMENTO.test(semLugar)
        ? null
        : /[,;]|\s(?:e|ou|como|tipo)\s|^\s*(?:seria|s[aã]o|[eé])/i.test(
              semLugar,
            )
          ? itensCitados(semLugar)
          : null;
    if (finalidade || lista) {
      const categoria = lista?.categoria ?? null;
      const detalha =
        categoria &&
        (!b.produto ||
          palavras(b.produto).some((p) => palavras(categoria).includes(p)));
      const itens = lista
        ? [...(categoria && !detalha ? [categoria] : []), ...lista.itens]
        : [];
      return buscar({
        ...b,
        produto: detalha ? categoria.slice(0, 80) : b.produto,
        itens: [...new Set([...b.itens, ...itens])].slice(0, 8),
        finalidade: finalidade ?? b.finalidade,
        lugares: lugares.length ? lugares : b.lugares,
      });
    }
  }

  // Daqui em diante só complementos: pergunta com assunto próprio não é um deles.
  const elipse =
    /^e\s+(?!(?:se|como|por\s*que|porque|quando)(?![\p{L}]))/iu.test(fala);
  const restrito = RESTRINGE.test(fala) || RESTRINGE.test(c.conteudo);
  const deUm = UM_DOS_RESULTADOS.test(n);
  // "tem que aceitar cachorro": aqui "tem" não é pergunta.
  let dito = (
    RESTRINGE.test(fala) ? fala.replace(/[\s,.;:?!]+$/, "") : c.conteudo
  )
    .replace(/^e\s+(?=\p{L})/iu, "")
    .replace(RESTRINGE, "")
    .trim();
  if (elipse) dito = conteudoDoPedido(dito).conteudo;
  if (!dito) return null;
  const p = lerPedido(dito, uf);

  // "e o telefone dela?", "e o endereço?": outro dado da mesma coisa.
  const atributo = ATRIBUTO.exec(dito);
  if (
    atributo &&
    !lugares.length &&
    (elipse || deUm || correcao || citaRadical(b, dito)) &&
    curto(dito, 6)
  ) {
    if (ATRIBUTO.test(b.quem) && b.produto)
      return buscar({ ...b, quem: atributo[0].toLowerCase() });
    return buscar(somar(b, atributo[0].toLowerCase()));
  }
  // "e o ingresso dele, quanto custa?": mais uma informação sobre a mesma coisa.
  if (deUm && curto(fala, 14) && !lugares.length) {
    const sobre = dito
      .replace(/\s*(?<![\p{L}])(?:d|n)(?:el|ess|est)[ea](?![\p{L}])/giu, "")
      .replace(/\s+,/g, ",")
      .trim();
    if (sobre) return buscar(somar(b, sobre));
  }
  // Correção só da finalidade: "é para galinha" depois de "ração para cavalo".
  const para = /^para\s+(?!(?:a\s+)?(?:revend|uso|consumo))(.{2,40})$/iu.exec(
    dito,
  );
  const campo = b.produto ? "produto" : "quem";
  if (para && (correcao || elipse) && /\spara\s/i.test(b[campo] ?? ""))
    return buscar({
      ...b,
      [campo]: b[campo]!.replace(/\spara\s.*$/i, ` para ${para[1]}`),
      itens: [],
    });
  // Pausa por voz ou homófono: "só opiniões de carro" logo depois de "pneus".
  const nucleo = palavras(b.produto ?? b.quem)[0];
  const primeira = palavras(dito)[0];
  if (
    nucleo &&
    primeira &&
    nucleo !== primeira &&
    (restrito || correcao) &&
    curto(dito, 5) &&
    !lugares.length &&
    esqueleto(nucleo).length >= 3 &&
    esqueleto(nucleo) === esqueleto(primeira)
  ) {
    const original = palavrasOriginais(b.produto ?? b.quem)[0] ?? nucleo;
    const certo = dito.replace(/^[\p{L}-]+/u, original);
    return {
      acao: "esclarecer",
      pergunta: `Você quis dizer “${certo}” ou “${dito}” mesmo?`,
      pendente: { tipo: "confirmar", busca: { ...b, produto: certo } },
      relacao,
    };
  }
  // "pneus de carro", "só pneus de carro": o mesmo produto, mais detalhado.
  const alvo = p?.produto && mesmoTipo(p.quem, b.quem) ? p.produto : dito;
  const produtoAtual = palavras(b.produto ?? b.quem);
  const doDito = palavras(lugaresCitados(alvo, uf).resto);
  const refina =
    !c.perguntou &&
    curto(alvo, 8) &&
    doDito.length > produtoAtual.length &&
    produtoAtual.every((x) => doDito.includes(x)) &&
    (doDito[0] === produtoAtual[0] || !!citado) &&
    !FALA_COMUM.test(n) &&
    !/[,;]/.test(semPausas(alvo));
  if (refina) {
    const texto = semPausas(lugaresCitados(alvo, uf).resto).slice(0, 80);
    const nova = {
      ...b,
      ...(b.produto ? { produto: texto } : { quem: texto }),
      lugares: lugares.length ? lugares : b.lugares,
    };
    return buscar(nova);
  }
  // O mesmo pedido, dito outra vez ("traga os distribuidores de pneus"): repete, sem perder as cidades.
  if (
    p &&
    mesmoTipo(p.quem, b.quem) &&
    (c.pediu || c.perguntou || correcao) &&
    p.produto &&
    palavras(p.produto).every((x) =>
      palavras(`${b.produto} ${b.itens.join(" ")}`).includes(x),
    )
  )
    return buscar({ ...b, lugares: lugares.length ? lugares : b.lugares });

  // "que tenha aula no sábado", "e que parcele no cartão", "aro 15": condição do que se procura.
  const desejada =
    /^(?:e\s+|mas\s+)?(que\s+(?:n[aã]o\s+)?\p{L}+(?:a|e|am|em)(?:\s.+)?)$/iu.exec(
      semMotivo(fala.replace(/[\s,.;:!]+$/, "")),
    );
  if (
    desejada &&
    !/\?\s*$/.test(fala) &&
    curto(desejada[1]!, 12) &&
    !/^que\s+(?:pena|coisa|maravilha|bacana|beleza|vergonha|triste|ele|ela|hora|horas)(?![\p{L}])/iu.test(
      desejada[1]!,
    )
  )
    return buscar(somar(b, desejada[1]!));
  if (
    /\d/.test(fala) &&
    curto(fala, 5) &&
    !c.perguntou &&
    semVerbo(dito) &&
    !FALA_COMUM.test(n) &&
    !lugares.length
  )
    return buscar(
      somar(b, dito.replace(/\s+(?:est[aá]|t[aá]|ok|certo)$/iu, "")),
    );
  // Dia e hora: "e no feriado?".
  if ((elipse || restrito) && TEMPORAL.test(dito) && curto(dito, 5))
    return buscar(somar(b, comPreposicao(c.conteudo, dito)));
  // Condição somada: "só os que vendem no atacado", "e quais deles têm entrada gratuita…?", "com estacionamento".
  const condicao =
    restrito ||
    deles ||
    (CONDICAO.test(dito) &&
      !(elipse && /^de\s/i.test(dito)) &&
      curto(dito, 14) &&
      !c.perguntou);
  if (condicao && !FALA_COMUM.test(n) && !citado) {
    const texto = restricaoDe(dito);
    if (texto)
      return buscar({
        ...somar(b, texto),
        lugares: lugares.length ? lugares : b.lugares,
      });
  }
  // "e de piso?", "e tinta?": outro produto, mesma cidade.
  if (
    (elipse || correcao) &&
    p &&
    curto(dito, 8) &&
    semVerbo(dito) &&
    !FALA_COMUM.test(n)
  )
    return buscar(
      trocarAssunto(b, p, /^e\s+(?:de|do|da)\s/iu.test(fala)),
      relacao,
    );
  return null;
}

/** Lugar que não é município ("porto de galinhas"): vale como foi dito. */
const comoNome = (t: string) =>
  t
    .split(/\s+/)
    .map((x) =>
      /^(?:de|da|do|das|dos|e)$/i.test(x)
        ? x.toLowerCase()
        : x.charAt(0).toUpperCase() + x.slice(1),
    )
    .join(" ")
    .slice(0, 80);

const palavrasOriginais = (t: string) => t.match(/[\p{L}-]{2,}/gu) ?? [];

const somar = (b: Busca, r: string): Busca => ({
  ...b,
  restricoes: [...b.restricoes.filter((x) => x !== r), r.slice(0, 100)].slice(
    -5,
  ),
});

function comPreposicao(conteudo: string, dito: string) {
  const m = /^(?:e\s+)?((?:no|na|nos|nas|aos?|de|[aà]s?)\s+)/iu.exec(conteudo);
  return m && !/^(?:no|na|nos|nas|aos?|de)\s/iu.test(dito)
    ? `${m[1]}${dito}`
    : dito;
}

/** "os que vendem no atacado" → "que vendem no atacado"; "quais deles têm X" → "que têm X". */
function restricaoDe(dito: string) {
  const t = dito
    .replace(
      /^(?:(?:os|as|aquel[ea]s|lugares|empresas|uns|umas|alguns|algumas)\s+)?(?:(?:dess|dest|daquel|del)[ea]s(?:\s+(?:a[ií]|todos))?(?:\s+que\s+(?:voc[eê]|vc)\s+\p{L}+)?[\s,]*)?(?:quais\s+)?(?:(?:dos|das)\s+)?/iu,
      "",
    )
    .replace(/^(?:os|as)\s+(?=que)/i, "")
    .trim();
  if (!t) return "";
  return /^(?:que|com|sem|no|na|de|em|para|perto|até|ate|mais|abaixo|acima|aos?)\s/iu.test(
    t,
  ) || semVerboFinito(t)
    ? t
    : `que ${t}`;
}
const semVerboFinito = (t: string) =>
  !/^(?:t[eê]m|tem|vend\p{L}+|abr\p{L}+|entreg\p{L}+|aceit\p{L}+|fic\p{L}+|fun\p{L}+|atend\p{L}+|s[aã]o|est[aã]o|faz\p{L}*|oferec\p{L}+|cobr\p{L}+|trabalh\p{L}+|parcel\p{L}+)(?![\p{L}])/iu.test(
    t,
  );

/** "lojas de X", "cursos de X": o que varia é X. Em "telha de barro", o assunto é o conjunto. */
const QUEM_GENERICO =
  /^(?:lojas?|empresas?|cursos?|aulas?|escolas?|faculdades?|clinicas?|oficinas?|assistencias?|servicos?|casas?|locais|lugar(?:es)?|profission\w+|professor\w*|medicos?|consultorios?|eventos?|passeios?|autorizadas?|tecnicos?|feiras?|grupos?)\b/;

/** Troca o assunto e mantém o resto. "areia" troca o produto; "clínicas de fisioterapia", o pedido todo. */
function trocarAssunto(b: Busca, p: Busca, soProduto = false): Busca {
  const inteiro =
    !soProduto && !!p.produto && (mesmoTipo(p.quem, b.quem) || !b.produto);
  const texto = [p.quem, p.produto].filter(Boolean).join(" de ");
  return {
    ...b,
    ...(inteiro
      ? { quem: p.quem, produto: p.produto }
      : b.produto &&
          (FORNECIMENTO.test(b.quem) || QUEM_GENERICO.test(dobrar(b.quem)))
        ? { produto: texto.replace(/^(?:de|do|da)\s+/i, "").slice(0, 80) }
        : mesmoTipo(p.quem, b.quem) || !soProduto
          ? { quem: p.quem, produto: p.produto }
          : { produto: texto.slice(0, 80) }),
    itens: [],
    finalidade: p.finalidade ?? b.finalidade,
    lugares: p.lugares.length ? p.lugares : b.lugares,
  };
}

const CONFIRMA =
  /^(?:sim|pode|claro|isso|quero|ok|certeza|por favor|ampli(?:e|a|ar)|exato|exatamente|correto)\b/;
const SO_DA_AMPLIACAO =
  /^(?:sim|pode|claro|isso|quero|ok|certeza|por|favor|ampli\w*|jardis|busca|pesquisa|pesquis\w*|procur\w*|busqu\w*|buscar|outras?|cidades?|regiao|proximas?|perto|estado|todo|toda|brasil|la|mesmo|tambem|entao|ser|voce|eu|que|me|em|de|o|a|as|os|no|na|exato|exatamente|correto|foi)$/;

/** Pedido novo e completo nesta frase? null = não dá para afirmar (o modelo decide). */
function pedidoNovo(
  fala: string,
  c: ReturnType<typeof conteudoDoPedido>,
  anterior: BuscaAnterior | undefined,
): DecisaoTurno | null {
  const n = normalizar(fala);
  const explicito = PEDIDO_DE_BUSCA.test(n);
  const internet = NA_INTERNET.test(n) || explicito;
  const atual =
    ATUAL(n) &&
    !/^(?:me )?(?:expli|ensin|como (?:funciona|fazer|faco))/.test(n);
  const doPedido = normalizar(c.conteudo);
  if (
    !internet &&
    !atual &&
    !c.verbo &&
    (EXPLICACAO.test(n) || EXPLICACAO.test(doPedido))
  )
    return null;
  if (!internet && (CONSELHO.test(n) || INTENCAO_PROPRIA.test(doPedido)))
    return null;
  const { lugares } = lugaresCitados(c.conteudo);
  const tipo = FORNECIMENTO.exec(c.conteudo);
  const oferece = QUEM_OFERECE.test(limparNucleo(c.conteudo));
  const umSo =
    !!tipo &&
    !/s$/i.test(tipo[0]) &&
    /(?<!\p{L})(?:o|a|do|da|ao|pelo|pela|esse|essa)\s+\S*$/iu.test(
      fala.slice(0, dobrar(fala).indexOf(dobrar(tipo[0]))),
    );
  // "O prazo de entrega do fornecedor Zyxwv": uma empresa certa, sem lugar, é assunto dos registros.
  if (umSo && !lugares.length && !internet) return null;
  const afirma =
    !c.pediu &&
    !c.perguntou &&
    (AFIRMA.test(lugaresCitados(fala).resto) || umSo);
  // "lojas de celular em Contagem": só o assunto, sem verbo e sem relato.
  const soltas =
    !c.pediu &&
    !c.perguntou &&
    !afirma &&
    curto(c.conteudo, 12) &&
    semVerbo(c.conteudo);
  const pede = c.pediu || c.perguntou || soltas;
  const pesquisar = (busca: Busca, firme: boolean): DecisaoTurno => ({
    acao: "pesquisa",
    busca,
    consulta: descreverBusca(busca),
    relacao: "nova",
    firme,
  });
  const inteira = (): Busca => ({
    ...VAZIA,
    quem: consultaDireta(fala).slice(0, 80) || c.conteudo.slice(0, 80),
  });
  if (!afirma && pede) {
    const p = lerPedido(c.conteudo, anterior?.busca.lugares[0]?.uf);
    const desconhecido =
      /\s(?:em|na cidade de)\s+(\p{Lu}[\p{L}'-]+(?:\s+(?:d[aeo]s?\s+)?\p{Lu}[\p{L}'-]+)*)\s*$/u.exec(
        ` ${c.conteudo}`,
      );
    if (
      p &&
      (tipo || oferece) &&
      !lugares.length &&
      desconhecido &&
      !/^(?:atacado|varejo)/i.test(desconhecido[1]!)
    )
      return {
        acao: "esclarecer",
        pergunta: `Não reconheci a cidade “${desconhecido[1]}”. Qual é a cidade?`,
        pendente: {
          tipo: "cidade",
          busca:
            lerPedido(
              c.conteudo.slice(0, Math.max(0, desconhecido.index - 1)).trim(),
            ) ?? p,
        },
        relacao: "nova",
      };
    if (p && lugares.length && (!HORARIO.test(n) || tipo))
      return pesquisar(p, true);
    if (HORARIO.test(n) || (p && lugares.length)) {
      const { resto } = lugaresCitados(consultaDireta(fala));
      return pesquisar(
        {
          ...VAZIA,
          quem: limparNucleo(resto).slice(0, 80) || inteira().quem,
          lugares,
        },
        true,
      );
    }
    if (p && PERTO.test(doPedido)) {
      const semPerto: Busca = {
        ...p,
        quem:
          p.quem
            .replace(
              /\s*(?:aqui|mais|bem|por)?\s*(?:perto|pr[oó]xim\p{L}*|aqui)\b.*$/iu,
              "",
            )
            .trim() || p.quem,
        produto:
          p.produto
            ?.replace(
              /\s*(?:aqui|mais|bem|por)?\s*(?:perto|pr[oó]xim\p{L}*|aqui)\b.*$/iu,
              "",
            )
            .trim() || null,
      };
      return anterior?.busca.lugares.length
        ? pesquisar({ ...semPerto, lugares: anterior.busca.lugares }, true)
        : {
            acao: "esclarecer",
            pergunta: "Em qual cidade?",
            pendente: { tipo: "cidade", busca: semPerto },
            relacao: "nova",
          };
    }
    if (
      p &&
      (tipo || oferece) &&
      (c.pediu || c.perguntou || /s\b/.test(tipo?.[0] ?? ""))
    ) {
      const plural = oferece || /s$/i.test(tipo![0]) || c.pediu;
      if (plural && (p.produto || oferece)) {
        const cidades = anterior?.busca.lugares ?? [];
        // Outro produto, mesma classe de pedido: as cidades ditas continuam valendo.
        return pesquisar(
          {
            ...p,
            lugares:
              cidades.length && mesmoTipo(p.quem, anterior!.busca.quem)
                ? cidades
                : [BRASIL],
          },
          true,
        );
      }
    }
    // Lugar que não é município ("pousada em Monte Verde"): vale como foi dito.
    if (p && soltas && desconhecido && !lugares.length)
      return pesquisar(p, true);
    if (internet) {
      const q = consultaDireta(fala);
      if (q.length >= 3)
        return pesquisar({ ...VAZIA, quem: q.slice(0, 80) }, true);
    }
    const dadoPublico = DADO_PUBLICO.test(n) && (c.pediu || c.perguntou);
    if (dadoPublico && p) return pesquisar(p, false);
    if (PRECO.test(n) && (c.pediu || c.perguntou))
      return pesquisar(inteira(), false);
  }
  if (
    atual &&
    (c.perguntou || c.pediu || PERGUNTA.test(n)) &&
    !/^(?:como (?:voce|vc)|tudo)\b/.test(n)
  )
    return pesquisar(inteira(), true);
  if (internet) return pesquisar(inteira(), true);
  return null;
}

const PERGUNTA =
  /^(?:qual|quais|quanto|quantos|quantas|quando|onde|quem|como|o que|que|existe|tem|ha)\b/;
const PEDIDO_DE_BUSCA =
  /^(?:(?:voce )?(?:pode|poderia|consegue|conseguiria) )?(?:me )?(?:pesquis(?:e|a|ar)|procur(?:e|a|ar)|busqu(?:e|em)|buscar?|consult(?:e|ar)|descubra|descobrir|verifi(?:que|car))\b/;

/** A pergunta sem o pedido e sem cortesias: "Jardis, pesquise na internet sobre a história do café, por favor". */
export function consultaDireta(texto: string) {
  let c = limparFala(texto).replace(
    /^\s*(?:(?:voc[eê]\s+)?(?:pode|poderia|consegue|conseguiria)\s+)?(?:me\s+)?(?:pesquis\p{L}*|procur\p{L}*|busqu\p{L}*|busc\p{L}*|consult\p{L}*|descubr\p{L}*|descobr\p{L}*|verifiqu\p{L}*|verific\p{L}*|diga|diz|fale|fala|informe|passe|passa|mostre|mostra)\s+(?:(?:na\s+internet|na\s+web|no\s+google|online)\s+)?(?:(?:sobre|por|a\s+respeito\s+d[eoa]s?|informa[cç][õo]es\s+sobre|para\s+mim)\s+)?/iu,
    "",
  );
  for (let i = 0; i < 2; i++)
    c = c.replace(
      /[\s,]*(?:na internet|na web|no google|online|com (?:as |os )?(?:fontes|links|refer[eê]ncias)|e (?:me )?(?:mostre|traga|cite) (?:as )?fontes|por favor)?[\s?.!,;:]*$/i,
      "",
    );
  return c.trim().slice(0, 200);
}

/** Frases que só pedem a FORMA da resposta ("Informe o nome, telefone e site"): ficam para o modelo. */
const DA_FORMA =
  /^(?:informe|inclua|responda|mostre|apresente|use|organize|traga|liste|coloque|separe|formate|em tabela|em lista)\b(?=[^.?!]*\b(?:nomes?|telefones?|sites?|enderecos?|cidades?|tabela|lista|topicos|fontes|ordem|contatos?)\b)/;

const frases = (t: string) =>
  t
    // "Não precisa criar tarefa, só…": a modalidade recusada não faz parte do pedido.
    .replace(
      /(?<![\p{L}])(?:n[aã]o|sem|nem)(?![\p{L}])[^,.;!?]{0,40}?(?:tarefas?|segundo\s+plano|agente)(?![\p{L}])(?:\s+(?:nenhuma|n[aã]o|est[aá]|certo|ok|para\s+isso)(?![\p{L}]))*[\s,.;:!-]*(?:(?:s[oó]|apenas|mas)\s+)?/giu,
      "",
    )
    // Pausa lida como ponto: "Quais museus eu posso visitar? Em Ouro Preto."
    .replace(
      /[.?!]+\s+(?=(?:em|no|na|para|com|perto\s+de)\s+[^.?!]{2,40}(?:[.?!]|$))/giu,
      " ",
    )
    .split(/(?<=[.?!;])\s+|\s*\n+\s*|[\s,]+ou seja[\s,]+/i)
    .map((f) => f.trim())
    .filter((f) => /[\p{L}\d]/u.test(f));

/** "lá", "nessa cidade", "na primeira cidade que eu falei" → a cidade já dita, por extenso. */
function resolverLugar(f: string, estado: BuscaAnterior | undefined) {
  if (!estado) return f;
  const atuais = estado.busca.lugares;
  const primeiro = estado.lugaresCitados?.[0] ?? atuais[0];
  const onde = (l: LugarDaBusca[]) => `em ${e(l.map((x) => x.nome))}`;
  let t = f;
  if (primeiro)
    t = t.replace(
      /(?:volta(?:ndo|r)?\s+)?(?:para|n|em)?\s*a?\s*primeira\s+cidade(?:\s+que\s+(?:eu\s+)?\p{L}+)?/iu,
      ` ${onde([primeiro])}`,
    );
  // Com outro nome próprio na frase ("faltou Jaraguá do Sul, vê lá também"), "lá" não é a cidade anterior.
  const outroNome = /\s\p{Lu}\p{L}{2,}/u.test(t);
  if (atuais.length && !outroNome && !lugaresCitados(t).lugares.length)
    t = t.replace(
      /(?<![\p{L}])(?:(?<!para\s)l[aá](?!\s+em)|ali|n[ea]ss[ea]s?\s+(?:mesm[ao]s?\s+)?(?:cidades?|lugar(?:es)?)|na\s+mesma\s+cidade)(?![\p{L}])/iu,
      onde(atuais),
    );
  return t.replace(/\s+/g, " ").trim();
}

/** Onde um pedido pode começar no meio da frase ("meu notebook parou, estou precisando de…"). */
const COMECO_DE_PEDIDO =
  /(?<=[\s,])(?=(?:eu\s+)?(?:quero|queria|preciso|gostaria|procuro|estou\s+(?:precisando|procurando|atr[aá]s|querendo))(?![\p{L}])|(?:tem|existe|h[aá])\s+algum|onde\s|quais\s|qual\s|quem\s+(?:que\s+)?\p{L}+[aei]m?\s|o\s+que\s+(?:que\s+)?(?:est|tem|h[aá]|aconte)|v[eê]\s+(?:em|na|no|a[ií])\s|que\s+horas|quanto\s+(?:custa|est[aá])|me\s+(?:di[zg]|pass|indi|fal|mostr|arrum|v[eê])|(?:pesquis|procur|busqu)[ae](?![\p{L}])|e\s+(?:em|no|na)\s)/giu;

const QUAIS_DELES =
  /^(?:e\s+)?(?:quais|qual|algum(?:a|as)?|alguns|tem\s+algum(?:a|as)?\s+que)\s+(?:del[ea]s\s+|que\s+)?((?:abr|fech|funcion|aceit|atend|entreg|parcel|oferec|trabalh|cobr|vend)\p{L}*|t[eê]m|faz(?:em)?|ficam?)(?=[\s?.!]|$)(.*)$/iu;

/** Uma frase, já sem reclamação: pedido completo, complemento do pedido em andamento ou nada (null). */
function lerFrase(
  frase: string,
  estado: BuscaAnterior | undefined,
  correcao: boolean,
): DecisaoTurno | null {
  if (estado) {
    const localidade = corrigirLocalidade(frase, estado.busca, correcao);
    if (localidade) return localidade;
  }
  const f = semMotivo(frase);
  const fn = normalizar(f);
  const c = conteudoDoPedido(f);
  // "Quais abrem no domingo?", "alguma atende pela Unimed?": sem dizer de quê, é do pedido em andamento.
  const dosPedidos = QUAIS_DELES.exec(f);
  if (estado && dosPedidos && curto(f, 12)) {
    const { lugares, resto } = lugaresCitados(
      `${dosPedidos[1]}${dosPedidos[2]}`,
    );
    const busca = somar(estado.busca, `que ${resto.replace(/[\s.?!]+$/, "")}`);
    return pesquisaDe(
      { ...busca, lugares: lugares.length ? lugares : busca.lugares },
      "continuacao",
    );
  }
  // Relato ("hoje fui a Contagem trocar os pneus"): sem pedido, não muda nada.
  if (
    !c.perguntou &&
    !c.pediu &&
    !correcao &&
    RELATO.test(fn) &&
    !NA_INTERNET.test(fn)
  )
    return null;
  const referencia = UM_DOS_RESULTADOS.test(fn) || AOS_RESULTADOS.test(fn);
  const outroAssunto =
    /^e\s/i.test(f) &&
    c.perguntou &&
    !referencia &&
    INFORMACAO_ATUAL.test(fn) &&
    palavras(c.conteudo).some(
      (p) =>
        !INFORMACAO_ATUAL.test(p) &&
        !HORARIO.test(p) &&
        !/^(?:consegue|ver|deu|certo|quanto|esta|abre\w*|fecha\w*|funciona\w*|fica\w*|custa\w*|horas?|horario)$/.test(
          p,
        ),
    );
  const podeSerNovo =
    !estado ||
    outroAssunto ||
    (!correcao &&
      !referencia &&
      !/^e\s/i.test(f) &&
      !RESTRINGE.test(f) &&
      !RESTRINGE.test(c.conteudo) &&
      !soLugar(f));
  const completo = podeSerNovo
    ? pedidoNovo(f, c, outroAssunto ? undefined : estado)
    : null;
  if (!estado || outroAssunto) return completo;
  const comAssuntoSeu =
    completo?.acao === "pesquisa" &&
    completo.busca.lugares.some((l) => l !== BRASIL);
  return (
    (comAssuntoSeu ? null : atualizar(f, c, estado, correcao)) ??
    completo ??
    pedidoNovo(f, c, estado)
  );
}

/** Pergunta, explicação ou conselho com assunto próprio: encerra o pedido em andamento. */
function temAssuntoSeu(f: string) {
  const n = normalizar(f);
  return (
    EXPLICACAO.test(n) ||
    CONSELHO.test(n) ||
    RELATO.test(n) ||
    (conteudoDoPedido(f).perguntou &&
      !AOS_RESULTADOS.test(n) &&
      !UM_DOS_RESULTADOS.test(n) &&
      !curto(f, 3))
  );
}

/** Palavras que só fazem sentido com o resto da conversa, ou que sobram de uma frase mal separada. */
export const DE_QUEM_FALA = /\b(?:meus?|minhas?|noss[oa]s?|tenho|sofro|moro)\b/;
const FAMILIA_OU_SAUDE =
  /\b(?:(?:meus?|minhas?|noss[oa]s?) (?:filh|mae|pai|esposa|marido|mulher|irma|avo|vo|neto|neta|ti[oa]|prim[oa]|sogr|namorad|amig|vizinh|cpf|rg|conta|endereco|telefone)\w*|tenho|sofro|sofre)\b/;
const SOLTA =
  /\b(?:iss[oa]|(?:d|n)?ess[ea]s?(?! (?:semana|mes|ano|noite|fim))|aquel[ea]s?|aquilo|[dn]isso|negocio|ele|ela|eles|elas|seguinte|assim|quero|queria|preciso|mora|moro|gosto|apaga\w*|mas quero)\b/;
/** "E a masculina?", "e o ingresso?": pode ser outra coisa ou mais um dado da mesma; as palavras não dizem. */
const ELIPSE_COM_ARTIGO = /^e\s+(?:o|a|os|as)\s+\p{L}/iu;

/**
 * A consulta montada se sustenta sozinha? Se sobrou referência solta, ou se o assunto inteiro foi trocado por
 * uma elipse ambígua, o código não arrisca uma busca errada: passa ao modelo, que lê a conversa e pode pedir a
 * pesquisa (`PESQUISAR:`).
 */
function sustenta(
  texto: string,
  d: Extract<DecisaoTurno, { acao: "pesquisa" }>,
  anterior?: BuscaAnterior,
) {
  if (d.relacao === "repeticao") return true;
  const b = d.busca;
  const assunto = normalizar([b.quem, b.produto, ...b.restricoes].join(" "));
  // O que a pessoa conta de si ou da família não vai à internet.
  const internet = NA_INTERNET.test(normalizar(texto));
  // "Pesquise na internet o significado do meu signo" é pedido explícito; parentesco e saúde, nunca.
  if ((internet ? FAMILIA_OU_SAUDE : DE_QUEM_FALA).test(assunto)) return false;
  if (SOLTA.test(assunto) && !internet) return false;
  // "Eu quis dizer Xaxirá": nome próprio desconhecido numa correção pode ser a cidade, não o produto.
  const trocado = b.produto ?? b.quem;
  if (
    anterior &&
    d.relacao === "correcao" &&
    /^\p{Lu}\p{L}+$/u.test(trocado) &&
    !citaDoPedido(anterior.busca, trocado)
  )
    return false;
  if (!anterior || !ELIPSE_COM_ARTIGO.test(limparFala(texto))) return true;
  return citaDoPedido(
    { ...anterior.busca, lugares: [] },
    [b.quem, b.produto].join(" "),
  );
}

/** A decisão do turno. A origem (texto ou voz) não entra aqui: a mesma mensagem decide igual. */
export function interpretarTurno(
  texto: string,
  anterior?: BuscaAnterior,
): DecisaoTurno {
  const d = decidir(texto, anterior);
  if (d.acao !== "pesquisa" || sustenta(texto, d, anterior)) return d;
  return {
    acao: "modelo",
    relacao: anterior && d.relacao === "nova" ? "continuacao" : d.relacao,
    podePedirPesquisa: true,
  };
}

function decidir(texto: string, anterior?: BuscaAnterior): DecisaoTurno {
  const modelo = (
    relacao: Relacao,
    podePedirPesquisa = true,
  ): DecisaoTurno => ({
    acao: "modelo",
    relacao,
    podePedirPesquisa,
  });
  const limpa = limparFala(desfazerEmendas(texto, anterior?.busca));
  const n = normalizar(limpa);
  if (!n) return modelo("social", false);

  // Trabalho em segundo plano: só a pedido, levando o pedido em andamento inteiro.
  if (pedeTarefa(texto))
    return {
      acao: "tarefa",
      texto: pedidoDeTarefa(texto, anterior),
      relacao: anterior ? "continuacao" : "nova",
    };

  const internet = NA_INTERNET.test(n);
  const proprios =
    !internet &&
    (REGISTROS_PROPRIOS.test(n) ||
      (CONDICAO_COMERCIAL.test(n) && !lugaresCitados(limpa).lugares.length) ||
      citaEmpresaPropria(semEmpresaPropria(limpa)));
  if (proprios) return modelo("nova", false);
  // Texto colado ou relato longo: não é um pedido de busca a desmontar (e o custo da leitura fica limitado).
  if (limpa.length > 1200) return modelo("nova");

  // Resposta à pergunta que o Jardis acabou de fazer.
  if (anterior?.pendente) {
    const { tipo, busca } = anterior.pendente;
    if (tipo === "confirmar" && CONFIRMA.test(n) && curto(limpa, 6))
      return pesquisaDe(busca, "correcao");
    if (tipo === "cidade") {
      const { lugares } = lugaresCitados(limpa);
      if (lugares.length && curto(limpa, 8))
        return pesquisaDe({ ...busca, lugares }, "continuacao");
    }
  }
  if (
    anterior?.ampliarPara &&
    CONFIRMA.test(n) &&
    normalizar(lugaresCitados(limpa).resto)
      .split(/[^a-z0-9]+/)
      .every((p) => SO_DA_AMPLIACAO.test(p))
  ) {
    const { lugares } = lugaresCitados(limpa);
    return pesquisaDe(
      {
        ...anterior.busca,
        lugares: lugares.length ? lugares : [anterior.ampliarPara],
      },
      "continuacao",
    );
  }
  // "Não, não amplie": recusa a sugestão; o pedido fica como estava.
  if (anterior?.ampliarPara && /^nao\b.*\bampli/.test(n) && curto(limpa, 8))
    return modelo("social", false);
  if (CONVERSA_SOCIAL.test(n)) return modelo("social", false);

  let estado = anterior;
  let decisao: DecisaoTurno | null = null;
  let mudou = false;
  let reclamou = false;
  let propria = false;
  for (const bruta of frases(limpa)) {
    let f = limparFala(bruta);
    if (
      DA_FORMA.test(normalizar(f)) &&
      (decisao || curto(f, 14)) &&
      !lugaresCitados(f).lugares.length &&
      (decisao || !estado)
    )
      continue;
    const muda = MUDA_DE_ASSUNTO.exec(f);
    if (muda) {
      estado = undefined;
      decisao = null;
      mudou = true;
      f = f.slice(muda[0].length);
      if (!/[\p{L}]/u.test(f)) continue;
    }
    let correcao = reclamou;
    for (let i = 0; i < 5; i++) {
      const antes = f;
      // "Não é cimento, é areia" traz as duas partes: não é só reclamação.
      const queixa = RECLAMACAO.exec(f);
      if (queixa) {
        f = f.slice(queixa[0].length);
        correcao = reclamou = true;
      }
      const corrige = CORRIGE.exec(f);
      if (corrige) {
        f = f.slice(corrige[0].length);
        correcao = true;
      }
      f = limparFala(f);
      if (f === antes) break;
    }
    f = f.replace(/^[\s,]+/, "");
    if (correcao)
      f = f.replace(/^(?:[eé]|era|s[aã]o|seriam?)\s+(?!que\s)/iu, "");
    if (correcao) f = f.replace(QUE_EU_QUIS, "");
    f = resolverLugar(f, estado);
    if (!/[\p{L}\d]/u.test(f)) continue;
    const muda2 = MUDA_DE_ASSUNTO.exec(f);
    if (muda2) {
      estado = undefined;
      decisao = null;
      mudou = true;
      f = f.slice(muda2[0].length);
      if (!/[\p{L}]/u.test(f)) continue;
    }
    if (CONTEUDO_A_PRODUZIR.test(normalizar(f))) {
      propria = true;
      continue;
    }
    let nova = lerFrase(f, estado, correcao);
    // O pedido pode vir depois de um relato ou de um comentário: vale a parte que pede.
    if (!nova || (nova.acao === "pesquisa" && nova.relacao === "nova"))
      for (const m of f.length > 500
        ? []
        : [...f.matchAll(COMECO_DE_PEDIDO)].slice(0, 4)) {
        const parte = limparFala(f.slice(m.index));
        const antes = f.slice(0, m.index);
        if (!nova && CONTEUDO_A_PRODUZIR.test(normalizar(parte))) break;
        // Com o pedido já lido, só troca se o começo era mesmo outra frase (relato ou comentário).
        if (nova && !(RELATO.test(normalizar(antes)) || estado)) break;
        const daParte = lerFrase(parte, estado, correcao);
        // O relato antes do pedido ("meu filho tem diabetes, onde encontro…") não vai à busca.
        if (
          daParte &&
          (!nova ||
            daParte.relacao !== "nova" ||
            RELATO.test(normalizar(antes)))
        ) {
          // "Furei o pneu aqui em Juiz de Fora, tem alguma borracharia?": o lugar foi dito no comentário.
          const onde = lugaresCitados(antes).lugares;
          if (
            daParte.acao === "pesquisa" &&
            daParte.relacao === "nova" &&
            onde.length &&
            !lugaresCitados(parte).lugares.length
          ) {
            const busca = { ...daParte.busca, lugares: onde };
            nova = { ...daParte, busca, consulta: descreverBusca(busca) };
          } else if (
            daParte.acao === "esclarecer" &&
            daParte.pendente.tipo === "cidade" &&
            onde.length
          )
            nova = pesquisaDe(
              { ...daParte.pendente.busca, lugares: onde },
              "nova",
            );
          else nova = daParte;
          break;
        }
      }
    if (!nova) {
      propria ||= temAssuntoSeu(f);
      continue;
    }
    decisao = nova;
    if (nova.acao === "pesquisa")
      estado = {
        ...estado,
        busca: nova.busca,
        execucao: "nao_iniciada",
        lugaresCitados: juntarLugares(estado, nova.busca),
      };
  }
  if (decisao) return decisao;
  if (mudou)
    return {
      acao: "modelo",
      relacao: "nova",
      podePedirPesquisa: true,
      mudouDeAssunto: true,
    };
  if (propria || !anterior) return modelo("nova");
  return modelo(reclamou ? "correcao" : "continuacao");
}

const pesquisaDe = (busca: Busca, relacao: Relacao): DecisaoTurno => ({
  acao: "pesquisa",
  busca,
  consulta: descreverBusca(busca),
  relacao,
  firme: true,
});

/** Histórico dos lugares pedidos, do mais antigo ao mais novo, sem repetição. */
export function juntarLugares(
  anterior: BuscaAnterior | undefined,
  b: Busca,
): LugarDaBusca[] {
  const todos = [
    ...(anterior?.lugaresCitados ?? []),
    ...(anterior?.busca.lugares ?? []),
    ...b.lugares,
  ];
  return todos
    .filter(
      (l, i) =>
        !todos.slice(i + 1).some((x) => x.nome === l.nome && x.uf === l.uf),
    )
    .slice(-8);
}

/** "Agora crie uma tarefa para isso" leva a busca em andamento inteira, com as cidades. */
export function pedidoDeTarefa(texto: string, anterior?: BuscaAnterior) {
  if (
    !anterior ||
    citaEmpresaPropria(texto) ||
    FORNECIMENTO.test(dobrar(texto))
  )
    return texto;
  const { lugares } = lugaresCitados(texto);
  const b = { ...anterior.busca, ...(lugares.length && { lugares }) };
  const onde = b.lugares.length ? ` em ${e(b.lugares.map((l) => l.nome))}` : "";
  return `Pesquise ${descreverBusca(b, false)}${onde}`;
}
