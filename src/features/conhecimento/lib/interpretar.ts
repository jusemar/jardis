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
  /\b(r\$|reais|real|preco|precos|custa|custam|custando|valor|fornece|fornecem|fornecedor|fornecedora|vende|vendem|distribuidora|distribuidor|atacado|pedido minimo|minimo|prazo|entrega|dias uteis|dias|pagamento|boleto|parcel|desconto|frete|estoque|disponivel|disponibilidade|esgotad|telefone|whatsapp|e-mail|email|contato|sku|gtin|ean|aumentou|baixou|subiu|caiu|mudou|agora e|na verdade|corrigindo)\b/;

/**
 * A mensagem PODE conter conhecimento comercial a registrar? (porta barata antes do extrator)
 * Exige um sinal comercial e algo concreto (número, e-mail ou telefone).
 */
export function temSinaisDeConhecimento(texto: string): boolean {
  const n = ` ${normalizar(texto.replace(/R\$/g, " r$ "))} `;
  const concreto =
    /\d|@|\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta)\b/.test(
      n,
    );
  return concreto && (SINAL_COMERCIAL.test(n) || /r\$/.test(n));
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
  if (
    /\b(mudando de assunto|outro assunto|outra coisa|esquece|deixa pra la)\b/.test(
      t,
    )
  )
    return false;
  const palavrasT = t.split(/\s+/).filter(Boolean);
  if (palavrasT.length > 12) return false;
  if (/^e\s/.test(t)) return true;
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
  return /\b(quais|compar\w*|list\w*|melhores?|mais barat\w*|menor preco|ranking)\b/.test(
    normalizar(texto),
  );
}
