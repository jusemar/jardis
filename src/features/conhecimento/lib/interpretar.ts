// Interpretação DETERMINÍSTICA de uma mensagem: empresas mencionadas, domínios/tarefas envolvidos,
// se é pergunta, grau de certeza e se pode conter conhecimento novo. Não depende do modelo.
import {
  type Dominio,
  DOMINIO_DO_TIPO,
  ECOSSISTEMA,
  SINAIS_DOMINIO,
} from "../constants/ecossistema";
import { ngramas, normalizar, tokenizar } from "./texto";

export type ContextoBasico = { id: string; slug: string; nome: string };

/** Contextos citados pelo nome/apelido (só entre os autorizados). */
export function contextosMencionados<T extends ContextoBasico>(
  texto: string,
  contextos: T[],
): T[] {
  const grams = new Set(ngramas(texto, 3));
  return contextos.filter((c) => {
    const apelidos = ECOSSISTEMA[c.slug]?.apelidos ?? [normalizar(c.nome)];
    return [normalizar(c.nome), ...apelidos].some((a) => grams.has(a));
  });
}

/** Domínios (compras, marketing…) sinalizados na mensagem. */
export function dominiosDaMensagem(texto: string): Dominio[] {
  const tokens = new Set(tokenizar(texto));
  return (Object.keys(SINAIS_DOMINIO) as Dominio[]).filter((d) =>
    SINAIS_DOMINIO[d].some((s) => tokens.has(s)),
  );
}

/** Contextos (entre os autorizados) responsáveis por um domínio. */
export function responsaveisPeloDominio<T extends ContextoBasico>(
  dominio: Dominio,
  contextos: T[],
): T[] {
  return contextos.filter((c) =>
    ECOSSISTEMA[c.slug]?.dominios.includes(dominio),
  );
}

export type Interpretacao = {
  empresas: string[];
  tarefas: Array<{ dominio: Dominio; responsavel: string; para?: string }>;
  pergunta: boolean;
};

/**
 * Organização transversal de uma solicitação: quais empresas e responsabilidades estão envolvidas.
 * Ex.: "consulte os fornecedores da Nooo… e solicite à Netviu uma campanha" →
 * compras/fornecedores → Nooo; marketing → Netviu (para a Nooo).
 */
export function interpretarSolicitacao<T extends ContextoBasico>(
  texto: string,
  contextos: T[],
): Interpretacao {
  const citados = contextosMencionados(texto, contextos);
  const dominios = dominiosDaMensagem(texto);
  const tarefas: Interpretacao["tarefas"] = [];
  for (const d of dominios) {
    const responsaveis = responsaveisPeloDominio(d, contextos);
    const citadoResponsavel = responsaveis.find((r) => citados.includes(r));
    const responsavel =
      citadoResponsavel ??
      (responsaveis.length === 1 ? responsaveis[0] : undefined);
    if (!responsavel) continue;
    // Serviço prestado a outra empresa citada (ex.: marketing da Netviu PARA a Nooo).
    const cliente = citados.find(
      (c) => c.id !== responsavel.id && c.slug !== "pessoal",
    );
    tarefas.push({
      dominio: d,
      responsavel: responsavel.nome,
      ...(cliente &&
        (d === "marketing" || d === "tecnologia") && { para: cliente.nome }),
    });
  }
  const empresas = new Set(citados.map((c) => c.nome));
  for (const t of tarefas) {
    empresas.add(t.responsavel);
    if (t.para) empresas.add(t.para);
  }
  return { empresas: [...empresas], tarefas, pergunta: ehPergunta(texto) };
}

const INTERROGATIVO =
  /^(jardis[,\s]+)?(qual|quais|quanto|quantos|quantas|quanta|como|onde|quem|quando|por que|porque|o que|existe|existem|sera|voce sabe|sabe me dizer)\b/;
const PEDIDO_ACAO =
  /\b(compare|comparar|consulte|consultar|liste|listar|mostre|mostrar|pesquise|pesquisar|verifique|solicite|solicitar|crie|criar|envie|enviar|compre|comprar|negocie|negociar|faca|fazer|prepare|preparar|recomende|sugira|analise|analisar|me diga|me fale|diga|fale|informe|explique|resuma)\b/;

/** Pergunta direta (com "?" ou iniciada por interrogativo): nunca vira conhecimento. */
export function ehPerguntaDireta(texto: string): boolean {
  return texto.includes("?") || INTERROGATIVO.test(normalizar(texto));
}

/** É pergunta ou pedido de ação (exige resposta do modelo, não só o registro)? */
export function ehPergunta(texto: string): boolean {
  return ehPerguntaDireta(texto) || PEDIDO_ACAO.test(normalizar(texto));
}

export type Certeza = "afirmacao" | "terceiro" | "nao_confirmado" | "hipotese";

const HIPOTESE =
  /\b(acho|acredito|talvez|provavelmente|possivelmente|suponho|imagino|parece|pode ser|deve ser|sera que|quem sabe|se nao me engano|nao tenho certeza|hipotese|e se)\b/;
const NAO_CONFIRMADO =
  /\b(nao confirmou|nao confirmado|nao confirmada|a confirmar|sem confirmacao|precisa confirmar|falta confirmar|ainda vai confirmar|estimad[oa]|aproximadamente|uns|umas|cerca de)\b/;
const TERCEIRO =
  /\b(disse|disseram|falou|falaram|informou|informaram|segundo|de acordo com|me passaram|me passou|ouvi|li que|vi no site|no site|mandou|mandaram|respondeu|responderam|cotou)\b/;

/** Grau de certeza do que foi dito (opiniões e hipóteses não viram fatos). */
export function classificarCerteza(texto: string): Certeza {
  const n = normalizar(texto);
  if (HIPOTESE.test(n)) return "hipotese";
  if (NAO_CONFIRMADO.test(n)) return "nao_confirmado";
  if (TERCEIRO.test(n)) return "terceiro";
  return "afirmacao";
}

const SINAL_COMERCIAL =
  /\b(r\$|reais|real|preco|precos|custa|custam|custando|valor|fornece|fornecem|fornecedor|fornecedora|vende|vendem|distribuidora|distribuidor|atacado|pedido minimo|minimo|prazo|entrega|dias uteis|dias|pagamento|boleto|parcel|desconto|frete|estoque|disponivel|disponibilidade|esgotad|telefone|whatsapp|e-mail|email|contato|sku|gtin|ean|aumentou|baixou|subiu|caiu|mudou|agora e|na verdade|corrigindo|vence|vencem|vencimento|mensal|mensais|mensalidade|anual|cobra|cobram|honorarios|assinatura)\b/;

/**
 * A mensagem PODE conter conhecimento comercial a registrar? (porta barata antes do extrator)
 * Exige um sinal comercial e algo concreto (número, e-mail ou telefone).
 */
export function temSinaisDeConhecimento(texto: string): boolean {
  // "R$" é testado no texto original: a normalização remove o "$".
  const dinheiro = /R\$/i.test(texto);
  const n = ` ${normalizar(texto)} `;
  const concreto =
    /\d|@|\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta)\b/.test(
      n,
    );
  return concreto && (dinheiro || SINAL_COMERCIAL.test(n));
}

/** Contexto(s) candidatos para registrar um tipo de entidade, pelo domínio. */
export function contextosParaTipo<T extends ContextoBasico>(
  tipo: string,
  contextos: T[],
): T[] {
  const dominio = DOMINIO_DO_TIPO[tipo];
  return dominio ? responsaveisPeloDominio(dominio, contextos) : [];
}

/**
 * A mensagem continua o assunto anterior? ("e o prazo dela?", "e o telefone?", "quanto custa esse?").
 * Só então as entidades da resposta anterior são reaproveitadas — evita arrastar contexto para
 * um assunto novo ("mudando de assunto: …").
 */
export function ehContinuacao(texto: string): boolean {
  const t = normalizar(texto).trim();
  // Com acento, "É verdade que…" é pergunta nova; só a conjunção "e" continua o assunto.
  const conjuncao =
    /^[\s,]*e[\s,]/i.test(texto) &&
    !/^e (?:verdade|possivel|certo|normal|facil|dificil|preciso|necessario|permitido|melhor|bom|ruim)\b/.test(
      t,
    );
  if (
    /\b(mudando de assunto|outro assunto|outra coisa|esquece|deixa pra la)\b/.test(
      t,
    )
  )
    return false;
  const palavrasT = t.split(/\s+/).filter(Boolean);
  // Pela fala, a continuação vem em frases longas.
  if (palavrasT.length > (conjuncao ? 25 : 12)) return false;
  if (conjuncao) return true;
  if (
    /\b(dele|dela|deles|delas|desse|dessa|desses|dessas|disso|nele|nela|esse|essa|este|esta|mesmo|mesma)\b/.test(
      t,
    )
  )
    return true;
  return (
    palavrasT.length <= 6 &&
    /\b(preco|precos|valor|prazo|minimo|telefone|email|e-mail|pagamento|disponibilidade|contato|entrega)\b/.test(
      t,
    )
  );
}

/** Pedido de listagem ou comparação ("quais produtos…", "compare os preços…", "qual o mais barato"). */
export function ehListagem(texto: string): boolean {
  return /\b(quais|compar\w*|list\w*|mostr\w*|exib\w*|relacion\w*|melhores?|mais barat\w*|menor preco|ranking)\b/.test(
    normalizar(texto),
  );
}

// ---------------------------------------------------------------------------------------------
// INTENÇÃO (determinística, por frase). Decide o que o Jardis pode fazer com cada parte da mensagem:
// só registro, atualização e correção viram conhecimento; consulta, planejamento, execução, autorização
// e hipótese nunca gravam nada — e nenhuma delas é tratada como ação executada.
// ---------------------------------------------------------------------------------------------

export type Intencao =
  | "consulta"
  | "registro"
  | "atualizacao"
  | "correcao"
  | "planejamento"
  | "execucao"
  | "autorizacao"
  | "hipotetica"
  | "orientacao"
  | "conversa";

/** Intenções que podem gerar conhecimento (o resto nunca grava). */
export const INTENCOES_QUE_APRENDEM: ReadonlySet<Intencao> = new Set([
  "registro",
  "atualizacao",
  "correcao",
  "orientacao",
]);

const ACAO_REAL =
  "compr\\w*|ped\\w*|encomend\\w*|envi\\w*|mand\\w*|negoci\\w*|solicit\\w*|pe[cç]\\w*|cot\\w*|public\\w*|divulg\\w*|cri\\w*|contrat\\w*|pag\\w*|lig\\w*|agend\\w*|dispar\\w*|lanc\\w*|cancel\\w*|fech\\w*|pesquis\\w*|procur\\w*|busqu\\w*|fa[cz]\\w*";
const HIPOTETICA_RE =
  /(^|[,.;:]\s*|\be\s)se\s|(?<!\b(diga|dizer|saber|sabe|verifique|verificar|veja|ver|confira|conferir|informe|pergunte|cheque|checar)\s)\bse (a|o|os|as|eu|ele|ela|nos|a gente|houver|tiver|for|fosse|aumentar|subir|cair|baixar|mudar)\b|\b(suponha|supondo|hipotetic\w*|imagine|imaginando|digamos que|caso (eu|a|o|ele|ela|a gente|nos))\b/;
const AUTORIZACAO_RE =
  /\b(autorizo|autorizad[oa]s?|aprovo|aprovad[oa]|tem (a )?minha autorizacao|fica autorizad\w*|pode (comprar|fechar|enviar|mandar|pagar|negociar|seguir|prosseguir|encomendar|contratar|publicar|fazer o pedido))\b/;
const PLANEJAMENTO_RE =
  /\b(planej\w*|plano|estrategia|roteiro|cronograma|passo a passo|proximos passos|como (devo|deveria|posso|podemos|faco|fazer para|organizar)|o que (devo|deveria|voce sugere|voce recomenda|recomenda|sugere)|sugir\w*|sugere|recomend\w*|organiz\w*|prepar\w* (um|uma) (plano|proposta|estrategia|roteiro))\b/;
const EXECUCAO_RE = new RegExp(
  // Imperativo de ação real ("compre", "envie", "peça cotação", "crie a campanha"), inclusive
  // "quero que você…" e o pedido educado "pode/poderia/consegue comprar…?".
  `(^|[,;:]\\s*)(por favor\\s+)?(compre|encomende|envie|mande|negocie|solicite|peca|cote|publique|divulgue|crie|contrate|pague|ligue|agende|dispare|lance|cancele|feche|pesquise|procure|busque|faca)\\b|\\b(quero|preciso) que (voce )?(${ACAO_REAL})\\b|^(voce )?(pode|poderia|consegue) (${ACAO_REAL})\\b|\\bentre em contato\\b`,
);
const CONSULTA_RE =
  /(^|[,;:]\s*)(consulte|liste|mostre|exiba|apresente|relacione|compare|verifique|confira|veja|me diga|me fale|diga|fale|informe|explique|resuma|me mostre|me lembre|lembre-me)\b/;
const CORRECAO_RE =
  /\b(na verdade|corrigindo|correcao|corrija|corrigir|errei|estava errad\w*|esta errad\w*|o correto e|o certo e|e sim|correto e|correta e|empresa errada|lugar errado|registrou errado|registrou na|pertence (a|ao|as|aos)|nao pertence|nao e (uma |um )?(despesa|receita)|nao e mais valid\w*|deixou de valer|nao vale mais|desconsidere|incorret\w*)\b/;
/**
 * Orientação DURADOURA (preferência, regra, procedimento, correção de comportamento). Só com marca de
 * permanência: "responda em tópicos" sozinho vale para a tarefa atual e não é guardado.
 */
export const ORIENTACAO_RE =
  /\b(de agora em diante|a partir de agora|daqui (para|pra) frente|sempre que|toda vez que|quando eu (perguntar|pedir|falar|disser|mandar|quiser)|nunca mais|nao (faca|repita|associe|registre|coloque|mencione|use|misture)\b.*\b(novamente|mais|de novo|nunca)|prefiro que|minha preferencia|e regra|a regra e|o procedimento e|como procedimento|devem ser|precisam ser|tem que ser|e obrigatorio)\b|\b(deve|precisa|tem que|tera que) ser \w+(ad|id)[oa]s?\b/;
const ATUALIZACAO_RE =
  /\b(aumentou|aumentaram|baixou|baixaram|subiu|subiram|caiu|cairam|mudou|mudaram|alterou|reduziu|reajust\w*|passou a|passou para|agora (e|custa|custam|sao|esta|o|a)|atualize|atualizar|atualizou|novo preco|nova condicao)\b|\bde rs \d+( \d+)? para\b/;
const REGISTRO_RE = /^(registre|anote|guarde|memorize|lembre que|saiba que)\b/;
/**
 * Pedido de CONTEÚDO ou de AJUDA que a própria resposta atende ("faça uma tabela comparando…", "crie
 * um plano de estudos", "escreva um e-mail para um cliente", "me ajude a organizar…"): é conversa, não
 * ação externa nem informação a registrar. Critério gramatical: verbo de produção + artefato de texto
 * (ou "ajude a" + verbo; verbos de REDAÇÃO pura — escreva, redija, traduza, resuma — nunca executam nem
 * informam nada e bastam sozinhos). "Envie o e-mail", "crie a campanha da Nooo" e "faça o pedido" continuam
 * sendo execução (enviar não é produzir texto; campanha e pedido não são artefatos de texto).
 */
const PEDIDO_DE_CONTEUDO =
  /^(por favor\s+)?(me\s+)?(faca|facam|crie|escreva|redija|monte|elabore|gere|prepare|desenhe|traduza|reescreva|resuma|liste|compare|sugira|de|da)(-me)?(\s+(para|pra) mim)?\s+(me\s+)?((um|uma|uns|umas|o|a|os|as|algumas?|alguns|tres|cinco|\d+)\s+)?(\w+\s+)?(texto|tabela|lista|plano|resumo|exemplos?|rascunho|modelo|roteiro|mensagem|e ?mail|carta|post|legenda|descricao|comparacao|comparativo|explicacao|codigo|script|poema|historia|ideias?|sugest\w+|perguntas?|quadro|esquema|cronograma|checklist|planilha|apresentacao|discurso|frases?|nomes?|titulos?|slogans?)\b|^(por favor\s+)?(me\s+)?ajud\w*(-me)?(\s+me)?\s+(a|com)\s|^(por favor\s+)?(me\s+)?(escreva|redija|reescreva|traduza|resuma|descreva|parafraseie|revise|corrija o texto)\b/;

/** Divide a mensagem em frases (sem quebrar "R$ 85,00" nem abreviações comuns). */
export function frasesDe(texto: string): string[] {
  return texto
    .split(/(?<=[.!?;])\s+(?=["“(]?[A-ZÀ-Ú0-9])|\n+/)
    .map((f) => f.trim())
    .filter((f) => /[\p{L}\d]/u.test(f));
}

/** Intenção de UMA frase. */
export function intencaoDaFrase(frase: string): Intencao {
  const n = normalizar(frase.replace(/R\$/gi, " rs "))
    .replace(/^\s*(ola|oi)?[\s,]*jardis[\s,:;!.-]*/, "")
    .trim();
  if (!n) return "conversa";
  // Orientação duradoura vem antes: "Quando eu perguntar o preço, responda só o preço" não é pergunta.
  if (
    !frase.includes("?") &&
    ORIENTACAO_RE.test(n) &&
    !/\b(acho|acredito|talvez|provavelmente|possivelmente|suponho|imagino|sera que)\b/.test(
      n,
    )
  )
    return "orientacao";
  const pergunta = frase.includes("?") || INTERROGATIVO.test(n);
  if (HIPOTETICA_RE.test(n) || HIPOTESE.test(n)) return "hipotetica";
  if (pergunta) {
    if (EXECUCAO_RE.test(n) && /^(voce )?(pode|poderia|consegue)\b/.test(n))
      return "execucao";
    if (PLANEJAMENTO_RE.test(n)) return "planejamento";
    return "consulta";
  }
  if (AUTORIZACAO_RE.test(n)) return "autorizacao";
  if (REGISTRO_RE.test(n)) return "registro";
  // Frase que começa pelo sujeito e afirma um fato ("A reunião de planejamento da Netviu acontece…")
  // não é pedido de planejamento, mesmo contendo a palavra.
  if (
    /^(a|o|as|os|na|no|nas|nos|todo|toda|todos|todas)\s/.test(n) &&
    !CORRECAO_RE.test(n) &&
    ehDeclaracaoFactual(n)
  )
    return temSinaisDeConhecimento(frase) || !ATUALIZACAO_RE.test(n)
      ? "registro"
      : "atualizacao";
  if (PLANEJAMENTO_RE.test(n)) return "planejamento";
  // Depois do planejamento ("monte um plano para negociar…" segue sendo planejamento).
  if (PEDIDO_DE_CONTEUDO.test(n)) return "conversa";
  if (EXECUCAO_RE.test(n)) return "execucao";
  if (CONSULTA_RE.test(n)) return "consulta";
  // "Eu quero que você me diga…" pede informação: é consulta, nunca registro (mesmo com "cadastrado").
  if (semMolduraDePedido(frase) !== frase) return "consulta";
  if (CORRECAO_RE.test(n)) return "correcao";
  if (ATUALIZACAO_RE.test(n)) return "atualizacao";
  if (temSinaisDeConhecimento(frase)) return "registro";
  if (ehDeclaracaoFactual(n)) return "registro";
  return "conversa";
}

// Declaração DURÁVEL, por critérios gramaticais gerais (sem lista fechada de verbos nem de assuntos):
// afirmação (não pergunta, pedido ou hipótese — verificados antes), com âncora (empresa do ecossistema,
// a primeira pessoa ou um sujeito com artigo) e sem marca de estado passageiro ("hoje estou cansado",
// "vou almoçar"), a não ser que haja marca de recorrência ("todas as quartas eu estudo…").
const PRIMEIRA_PESSOA =
  /\b(eu|meu|minha|meus|minhas|comigo|nos|nosso|nossa|nossos|nossas)\b/;
const RECORRENCIA =
  /\b(todo|toda|todos|todas|sempre|diariamente|semanalmente|quinzenalmente|mensalmente|anualmente|cada|habitualmente|geralmente|normalmente|costum\w*|rotina)\b/;
const PASSAGEIRO =
  /\b(hoje|agora|neste momento|agora ha pouco|acabei de|acabou de|estou|esta noite|ontem|amanha|vou|vamos|irei|iremos)\b/;
// Vontade/intenção ("gostaria de", "quero", "pretendo") não é fato; relato de conhecimento adquirido
// ("aprendi que…", "descobri que…") é, mesmo sem pronome.
const VONTADE =
  /\b(gostaria|queria|quero|desejo|pretendo|preciso|precisaria|penso em|estou pensando|tenho vontade)\b/;
const RELATO_DE_CONHECIMENTO =
  /^(eu\s+)?(aprendi|descobri|percebi|notei|constatei|confirmei|fiquei sabendo|sei)\s+que\b/;
const CONVERSA_SOCIAL =
  /^(obrigad[oa]|valeu|ok|certo|beleza|entendi|legal|otimo|perfeito|bom dia|boa tarde|boa noite|tchau|ate (logo|mais)|tudo bem)\b/;

const PRONOME_DO_PROPRIETARIO = /\b(eu|meu|minha|meus|minhas|mim|comigo)\b/;
// Conselho, possibilidade, finalidade ou opinião: a resposta é conhecimento geral, não um fato dele.
const CONSELHO_OU_MODAL =
  /\b(posso|podia|poderia|devo|deveria|consigo|conseguiria|preciso|precisaria|(para|pra) (mim|\w+(ar|er|ir))|recomenda\w*|sugere|sugest\w*|acha|melhor|ideia|dica\w*)\b/;

/**
 * A mensagem pede ANÁLISE além dos dados (comparar, escolher, recomendar, explicar, avaliar)? Sem isso,
 * uma listagem é só listagem e a resposta inteira são os registros (pelo código).
 */
const PEDE_ANALISE =
  /\b(compar\w*|melhor\w*|pior\w*|mais barat\w*|mais car\w*|menor\w*|maior\w*|recomend\w*|sugir\w*|sugest\w*|sugere|analis\w*|avali\w*|por que|porque|explique|explica|resum\w*|vale a pena|devo|deveria|vantage\w*|desvantage\w*|diferen\w*|escolh\w*|prioriz\w*|ranking|risco\w*|confiave\w*|o que acha|qual deles|qual delas|(?:o|a|os|as) (?:mais|menos) \w+)\b/;
export function pedeAnalise(texto: string): boolean {
  return PEDE_ANALISE.test(normalizar(texto));
}

/**
 * MOLDURA do pedido ("eu quero que você me diga…", "gostaria de saber…"): diz QUEM pede, não o assunto.
 * Causa comprovada (2026-12-12, voz): o "eu" de "Eu quero que você me diga o nome de distribuidores…" fazia
 * a pergunta pública valer como fato do proprietário e ser bloqueada como dado empresarial. O assunto é o
 * que vem DEPOIS da moldura; pronome ou posse nele ("…qual é o MEU horário") continua contando.
 */
const MOLDURA_DO_PEDIDO =
  /^\s*(?:(?:ol[aá]|oi|ok|certo)[\s,]+)?(?:jardis[\s,:;!.-]+)?(?:por favor[\s,]+)?(?:eu\s+)?(?:quero|queria|gostaria|preciso|precisava|desejo)\s+(?:de\s+)?(?:(?:que\s+)?(?:(?:voc[eê]|vc|o jardis)\s+)?(?:me\s+)?(?:diga|dissesse|fale|falasse|informe|informasse|mostre|mostrasse|liste|listasse|passe|passasse|traga|trouxesse|indique|indicasse)|(?:que\s+)?(?:(?:voc[eê]|vc|o jardis)\s+)?me\s+(?:d[eê]|desse)|saber|conhecer)(?:\s+(?:para|pra)\s+mim)?(?=[\s,:])[\s,:]*/i;

/** O assunto do pedido, sem a moldura. Sem moldura, devolve o texto como está. */
export function semMolduraDePedido(texto: string): string {
  return texto.replace(MOLDURA_DO_PEDIDO, "");
}

/** Pedido de conselho, opinião, possibilidade ou finalidade ("o que acha?", "como posso…?"). */
export function pedeConselhoOuOpiniao(frase: string): boolean {
  return CONSELHO_OU_MODAL.test(normalizar(frase));
}

/**
 * Pedido de EXPLICAÇÃO GERAL (conceito, diferença, funcionamento, vantagens): "qual é a diferença entre um
 * distribuidor e um fabricante?", "explique as vantagens de comprar no atacado". É conhecimento geral, não
 * consulta a registros. Causa comprovada (2026-12-11): palavras de domínio faziam a pergunta conceitual virar
 * consulta empresarial (regras de negócio no contexto → provedor externo bloqueado por "dados empresariais").
 * Critério gramatical geral; NUNCA vale quando a frase aponta para registros: primeira pessoa (eu/nós),
 * empresa do ecossistema, cadastro/registro ou valores concretos (preço, prazo, estoque, cotação…).
 */
const EXPLICACAO_GERAL =
  /^(qual (e )?(a )?diferenca|quais (sao )?(as )?diferencas|(qual|quais) (e |sao )?(a |as )?(vantage\w*|desvantage\w*)|o que (e|sao|significa\w*)|como funciona\w*|explique|explica|me explique|defina|conceito)\b/;
const APONTA_PARA_REGISTROS =
  /\b(eu|meu|minha|meus|minhas|nos|nosso|nossa|nossos|nossas|temos|tenho|cadastr\w*|registr\w*|preco\w*|valor\w*|prazo\w*|estoque\w*|cotac\w*|orcamento\w*|pedido\w*)\b/;
/**
 * A frase aponta para os registros PRÓPRIOS (do proprietário ou das empresas)? Primeira pessoa, posse ou
 * menção a cadastro/registro. "Nos" fica de fora: é também a preposição ("nos sites").
 */
const APONTA_PARA_PROPRIOS =
  /\b(eu|meu|minha|meus|minhas|nosso|nossa|nossos|nossas|temos|tenho|tinha|tivemos|cadastr\w*|registr\w*|anotad\w*|guardad\w*)\b/;
export function apontaParaRegistrosProprios(frase: string): boolean {
  return APONTA_PARA_PROPRIOS.test(normalizar(semMolduraDePedido(frase)));
}

export function pedeExplicacaoGeral(frase: string): boolean {
  const n = normalizar(frase).replace(
    /^\s*(ola|oi)?[\s,]*jardis[\s,:;!.-]*/,
    "",
  );
  if (!EXPLICACAO_GERAL.test(n) || APONTA_PARA_REGISTROS.test(n)) return false;
  return !tokenizar(n).some((t) => TERMOS_DAS_EMPRESAS.has(t));
}

/**
 * Pergunta sobre um FATO do próprio proprietário (rotina, hábitos, dados dele): "que esporte eu pratico
 * às quintas?", "qual é o meu horário…?". Não inclui pedidos de conselho ou de explicação ("como eu faço
 * para…", "o que eu devo…"). Critério gramatical geral (teste 13): sem registro, a resposta é do código.
 */
export function perguntaSobreFatoDoProprietario(frase: string): boolean {
  if (!ehPergunta(frase)) return false;
  const assunto = semMolduraDePedido(frase);
  const n = normalizar(assunto).replace(
    /^\s*(ola|oi)?[\s,]*jardis[\s,:;!.-]*/,
    "",
  );
  if (/^(como|por que|porque|e se)\b/.test(n)) return false;
  if (CONSELHO_OU_MODAL.test(n)) return false;
  return (
    PRONOME_DO_PROPRIETARIO.test(n) ||
    // Pedido com moldura que aponta para cadastro, registro ou memória ("quero que você me diga o telefone
    // do fornecedor cadastrado…"): segue protegido, mesmo sem registro encontrado.
    (assunto !== frase &&
      (APONTA_PARA_PROPRIOS.test(n) || /\bmemoria\b/.test(n)))
  );
}

const TERMOS_DAS_EMPRESAS = new Set(
  Object.values(ECOSSISTEMA).flatMap((p) => p.apelidos.flatMap(tokenizar)),
);

/**
 * Pergunta sobre RESPONSABILIDADE por um domínio ("quem cuida do marketing da Nooo?", "qual empresa trata
 * das compras?"): respondida pela interpretação do ecossistema, não é pergunta sobre um fato registrado.
 * Critério gramatical (quem/qual empresa/responsável/cuidar/tratar) + domínio reconhecido.
 */
const RESPONSABILIDADE =
  /\b(quem|qual empresa|que empresa|responsave(l|is)|cuida\w*|encarregad\w*|trata\w*)\b/;
export function perguntaDeResponsabilidade(frase: string): boolean {
  return (
    RESPONSABILIDADE.test(normalizar(frase)) &&
    dominiosDaMensagem(frase).length > 0
  );
}

/**
 * Pergunta sobre um FATO de uma empresa citada ("que dia é a reunião de diretoria da Jaaa?", "qual o
 * prazo da Vincis para…?"): precisa de conteúdo além do nome da empresa — "o que a Netviu faz?" é sobre
 * a empresa em si e fica com o modelo (descrição do ecossistema). Conselho, opinião e "como…" também.
 */
export function perguntaSobreFatoDaEmpresa<T extends ContextoBasico>(
  frase: string,
  empresas: T[],
): boolean {
  if (!ehPergunta(frase) || !contextosMencionados(frase, empresas).length)
    return false;
  const n = normalizar(frase).replace(
    /^\s*(ola|oi)?[\s,]*jardis[\s,:;!.-]*/,
    "",
  );
  if (/^(como|por que|porque|e se)\b/.test(n) || CONSELHO_OU_MODAL.test(n))
    return false;
  return tokenizar(frase).some((t) => !TERMOS_DAS_EMPRESAS.has(t));
}

/** A frase fala do próprio proprietário (primeira pessoa ou relato de algo que ele aprendeu)? */
export function ehSobreOProprietario(frase: string): boolean {
  const n = normalizar(frase).replace(
    /^\s*(ola|oi)?[\s,]*jardis[\s,:;!.-]*/,
    "",
  );
  return PRIMEIRA_PESSOA.test(n) || RELATO_DE_CONHECIMENTO.test(n);
}

/**
 * Afirmação durável sobre as empresas, sobre o proprietário ou sobre um assunto ("A Vincis realiza…",
 * "Todas as quartas eu estudo…", "O escritório fecha às 18h"). Conversa solta não entra.
 */
function ehDeclaracaoFactual(n: string): boolean {
  const palavras = n.split(" ").filter(Boolean);
  if (palavras.length < 5 || CONVERSA_SOCIAL.test(n) || VONTADE.test(n))
    return false;
  if (PASSAGEIRO.test(n) && !RECORRENCIA.test(n)) return false;
  if (RELATO_DE_CONHECIMENTO.test(n)) return true;
  const grams = new Set(ngramas(n, 2));
  const empresa = Object.values(ECOSSISTEMA).some((p) =>
    p.apelidos.some((a) => grams.has(a)),
  );
  return (
    empresa ||
    PRIMEIRA_PESSOA.test(n) ||
    /^(a|o|as|os|todo|toda|todos|todas)\s/.test(n)
  );
}

/** Rota do aprendizado: serviços/valores recorrentes × fornecimento de produtos. */
export const SINAIS_SERVICO =
  /\b(cobra|cobram|cobrar|cobrado|paga|pagam|pagamos|mensal|mensais|mensalidade|mensalidades|por mes|ao mes|anual|anuais|por ano|semanal|trimestral|vence|vencem|vencimento|honorario\w*|assinatura|contrato|contratad\w*|cliente|clientes|servico|servicos|prestad\w*|presta|prestam|hospedagem)\b/;
export const SINAIS_FORNECIMENTO =
  /\b(fornece|fornecem|fornecedor\w*|distribuidora|distribuidor|vende|vendem|produto\w*|kit|kits|unidades|pedido minimo|entrega|estoque|atacado|frete|sku|gtin|ean)\b/;

export type AnaliseIntencao = {
  /** Intenção que define a resposta (a mais exigente da mensagem). */
  principal: Intencao;
  frases: Array<{ frase: string; intencao: Intencao }>;
  /** Só as frases que podem virar conhecimento (registro/atualização/correção). */
  textoAprendivel: string;
  /** Há algo além do registro para responder (pergunta, plano, pedido de ação, hipótese)? */
  precisaResposta: boolean;
};

const PRIORIDADE: Intencao[] = [
  "autorizacao",
  "execucao",
  "planejamento",
  "consulta",
  "hipotetica",
  "correcao",
  "atualizacao",
  "orientacao",
  "registro",
  "conversa",
];

export function analisarIntencao(texto: string): AnaliseIntencao {
  const frases = frasesDe(texto).map((frase) => ({
    frase,
    intencao: intencaoDaFrase(frase),
  }));
  const presentes = new Set(frases.map((f) => f.intencao));
  const principal = PRIORIDADE.find((i) => presentes.has(i)) ?? "conversa";
  return {
    principal,
    frases,
    textoAprendivel: frases
      .filter((f) => INTENCOES_QUE_APRENDEM.has(f.intencao))
      .map((f) => f.frase)
      .join(" "),
    precisaResposta: frases.some(
      (f) =>
        !INTENCOES_QUE_APRENDEM.has(f.intencao) && f.intencao !== "conversa",
    ),
  };
}

const REFERENCIA_AO_ANTERIOR =
  /\b(como (eu )?(disse|falei|pedi)|voce (disse|falou|respondeu|mencionou)|anterior(mente)?|acima|de novo|novamente|repita|continue|continua|explique melhor|mais detalhes|detalhe mais|resuma (isso|isto|a resposta)|como assim|por que( isso)?|e depois|outra (dica|opcao|sugestao|ideia)|mais (uma|um|exemplos?|opcoes|ideias)|(a|o) (primeira|primeiro|segunda|segundo|terceira|terceiro|ultima|ultimo)|isso|isto|aquilo|disso|nisso|daquilo)\b/;

/**
 * A mensagem DEPENDE do que foi dito antes na conversa? Só então o histórico vai ao modelo.
 * Pergunta completa e autônoma ("Qual é o preço atual do kit na Horizonte?") não depende: mandar o
 * histórico fazia o modelo pequeno COPIAR a resposta anterior a uma pergunta parecida (causa
 * comprovada nos testes manuais da Etapa 11).
 */
export function dependeDoHistorico(texto: string): boolean {
  const t = normalizar(texto)
    .replace(/^(ola|oi)?\s*jardis\s*/, "")
    .trim();
  if (!t) return false;
  if (ehContinuacao(texto) || REFERENCIA_AO_ANTERIOR.test(t)) return true;
  // Pedido de ELABORAÇÃO sobre a resposta anterior, sem assunto próprio ("me dá um exemplo simples",
  // "explique melhor", "resuma em tópicos", "pode detalhar?"): só faz sentido com o histórico.
  if (
    t.split(/\s+/).length <= 8 &&
    /\b(exemplos?|detalh\w*|resum\w*|melhor|mais simples|simplifi\w*|aprofund\w*|continu\w*|de novo|outra vez|em topicos|em tabela|numa tabela|em uma tabela|em lista|traduz\w*|reformul\w*|mais curt\w*|mais long\w*)\b/.test(
      t,
    ) &&
    !/\b(de|do|da|dos|das|sobre)\s+(?!novo\b)\w{4,}/.test(
      t.replace(/\b(exemplos?|detalh\w*|resum\w*)\b/g, ""),
    )
  )
    return true;
  const palavras = t.split(/\s+/).length;
  // Muito curta e sem ser cumprimento/agradecimento ("e o prazo?", "por quê?", "e a Vincis?").
  return (
    palavras <= 4 &&
    !/^(ola|oi|bom dia|boa tarde|boa noite|obrigad[oa]|valeu|ok|certo|tchau)\b/.test(
      t,
    )
  );
}
