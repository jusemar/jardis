// Higiene do que o modelo vê e diz (puro, sem dependências do servidor; testado em unidade).
import type { interpretarSolicitacao } from "@/features/conhecimento/lib/interpretar";
import { normalizar } from "@/features/conhecimento/lib/texto";
import type { MensagemMotor } from "@/features/motores/types/motor";

// Confirmações escritas pelo CÓDIGO (registro/atualização/conflito) e listagens mostradas antes do
// modelo. No histórico enviado ao modelo elas são retiradas: o modelo pequeno imitava o formato e
// respondia consultas com "Atualizei na Nooo…" sem nada ter sido alterado (causa comprovada nos testes
// manuais da Etapa 11). O histórico gravado e mostrado ao usuário não muda.
const INICIO_CONFIRMACAO =
  /^\s*(\*\*)?(Registrei|Atualizei|Já estava registrado|Não alterei|O valor anterior ficou|Coloquei na|Ficou marcado|Encontrei mais de um|Em qual empresa devo|Qual produto você quis|Esta conversa é d[ao]|Ainda não executo ações|Nada foi feito)\b/;

/** Retira do texto do assistente as confirmações de registro e a listagem "Pelos registros do Jardis". */
export function semConfirmacoesDeRegistro(conteudo: string): string {
  const paragrafos = conteudo.split(/\n{2,}/);
  const resto: string[] = [];
  let pulandoListagem = false;
  for (const p of paragrafos) {
    if (/^\s*Pelos registros do Jardis:/.test(p)) {
      pulandoListagem = true;
      continue;
    }
    if (pulandoListagem && /^\s*(•|-|\[)/.test(p)) continue;
    pulandoListagem = false;
    // Frases de confirmação no início do parágrafo (podem vir várias seguidas).
    const frases = p.split(/(?<=[.?!])\s+(?=\S)/);
    while (frases.length && INICIO_CONFIRMACAO.test(frases[0])) frases.shift();
    const limpo = frases.join(" ").trim();
    if (limpo) resto.push(limpo);
  }
  return resto.join("\n\n");
}

export function historicoParaModelo(
  mensagens: MensagemMotor[],
): MensagemMotor[] {
  const saida: MensagemMotor[] = [];
  for (const m of mensagens) {
    if (m.papel !== "assistente") {
      saida.push(m);
      continue;
    }
    const limpo = semConfirmacoesDeRegistro(m.conteudo);
    if (limpo) saida.push({ ...m, conteudo: limpo });
  }
  return saida;
}

const ALEGACAO_DE_ACAO =
  /^\s*(\*\*)?(Registrei|Atualizei|Anotei|Salvei|Gravei|Cadastrei|Alterei|Solicitei|Enviei|Executei|Comprei|Encomendei|Negociei|Publiquei)\b/;

/**
 * Proteção na saída do modelo (texto e voz): se a resposta COMEÇA afirmando uma ação que o modelo não
 * pode fazer ("Atualizei na Nooo…"), essa primeira frase é descartada. A decisão sai na PRIMEIRA
 * palavra: se não for um verbo de alegação, tudo passa na hora (sem atrasar o 1º segmento da voz);
 * só quando for, a frase fica retida até terminar e é descartada.
 */
/** Alegação de ação em qualquer ponto da frase ("…foi registrado no Jardis: solicitei um desconto…"). */
const ALEGACAO_NA_FRASE =
  /\b(registrei|atualizei|anotei|salvei|gravei|cadastrei|alterei|solicitei|enviei|executei|comprei|encomendei|negociei|publiquei|contatei|foi (registrad|solicitad|enviad|executad|negociad|comprad|encomendad|publicad)[oa]|foram (registrad|solicitad|enviad|executad|negociad|comprad|encomendad|publicad)[oa]s)\b/i;

/**
 * Filtro por FRASE (pedidos de ação misturados com outra coisa): cada frase só sai inteira e é
 * descartada se alegar uma ação. Retém uma frase por vez — usado só quando a mensagem pede ação.
 */
export function filtroDeAlegacoesPorFrase(
  emitir: (delta: string) => void,
  descartarTambem?: RegExp | RegExp[],
) {
  const extras = descartarTambem
    ? Array.isArray(descartarTambem)
      ? descartarTambem
      : [descartarTambem]
    : [];
  let buffer = "";
  let emitiu = false;
  const soltar = (frase: string) => {
    if (ALEGACAO_NA_FRASE.test(frase)) return;
    if (extras.some((re) => re.test(frase))) return;
    const t = emitiu ? frase : frase.replace(/^\s+/, "");
    if (t) {
      emitir(t);
      emitiu = true;
    }
  };
  return {
    adicionar(delta: string) {
      buffer += delta;
      for (
        let m = /[.!?](\s)|\n/.exec(buffer);
        m;
        m = /[.!?](\s)|\n/.exec(buffer)
      ) {
        const corte = m.index + m[0].length;
        soltar(buffer.slice(0, corte));
        buffer = buffer.slice(corte);
      }
    },
    concluir() {
      if (buffer) soltar(buffer);
      buffer = "";
    },
  };
}

export function filtroDeAlegacoes(emitir: (delta: string) => void) {
  let buffer = "";
  let decidido = false;
  let aparar = false;
  const decidir = (final: boolean) => {
    const primeira = /^\s*(\*\*)?\p{L}+(?=[^\p{L}])/u.exec(buffer);
    if (!primeira && !final && buffer.length < 40) return;
    const alegacao = ALEGACAO_DE_ACAO.test(buffer);
    const fim = buffer.search(/[.!?](\s|$)|\n/);
    if (alegacao && fim < 0 && !final && buffer.length < 280) return;
    decidido = true;
    if (alegacao) {
      const corte = fim < 0 ? buffer.length : fim + 1;
      buffer = buffer.slice(corte).replace(/^[\s:]+/, "");
    }
    if (buffer) emitir(buffer);
    else aparar = true; // a frase descartada era tudo: tira o espaço inicial do que vier
    buffer = "";
  };
  return {
    adicionar(delta: string) {
      if (decidido) {
        if (aparar) {
          delta = delta.replace(/^\s+/, "");
          if (!delta) return;
          aparar = false;
        }
        return emitir(delta);
      }
      buffer += delta;
      decidir(false);
    },
    concluir() {
      if (!decidido) decidir(true);
    },
  };
}

/** Frases do MODELO sobre quem é responsável (descartadas quando o código já vai dizer isso). */
export const FRASE_SOBRE_RESPONSAVEL =
  /respons[aá]ve(l|is)|\bcuida(ria)?\b|encarregad|ficaria com|ficar[aá] a cargo|seria a (Nooo|Netviu|Vincis|Jaaa)|(Nooo|Netviu|Vincis|Jaaa) (seria|poderia|pode) (criar|cuidar|fazer|desenvolver)/i;

const PERGUNTA_DE_RESPONSAVEL =
  /\b(qual|quais|que) (empresa|empresas)\b|\bquem\b.*\b(cuida|cuidaria|faz|faria|cria|criaria|responsavel|responsaveis|seria|ficaria|atende|atenderia)\b|\bresponsave(l|is) (por|pel)/;
const DOMINIOS_DE_SERVICO = new Set([
  "marketing",
  "tecnologia",
  "contabilidade",
  "consultoria",
  "atendimento",
]);
const AREA_COM_ARTIGO: Record<string, string> = {
  compras: "pelas compras",
  fornecedores: "pelos fornecedores",
  produtos: "pelos produtos",
  catalogo: "pelo catálogo",
  vendas: "pelas vendas",
  marketing: "pelo marketing",
  tecnologia: "pela tecnologia",
  contabilidade: "pela contabilidade",
  consultoria: "pela consultoria",
  atendimento: "pelo atendimento",
  pessoal: "pelo contexto pessoal",
};

/** "A Netviu é a responsável pelo marketing da Nooo." — só quando a pergunta é sobre responsável. */
export function frasesDeResponsabilidade(
  texto: string,
  interpretacao: ReturnType<typeof interpretarSolicitacao>,
): string | null {
  if (!PERGUNTA_DE_RESPONSAVEL.test(normalizar(texto))) return null;
  const servicos = interpretacao.tarefas.filter((t) =>
    DOMINIOS_DE_SERVICO.has(t.dominio),
  );
  const tarefas = servicos.length ? servicos : interpretacao.tarefas;
  if (!tarefas.length) return null;
  const porEmpresa = new Map<string, string[]>();
  for (const t of tarefas) {
    const chave = `${t.responsavel}|${t.para ?? ""}`;
    const area = AREA_COM_ARTIGO[t.dominio] ?? `por ${t.dominio}`;
    porEmpresa.set(chave, [...(porEmpresa.get(chave) ?? []), area]);
  }
  return [...porEmpresa]
    .map(([chave, areas]) => {
      const [responsavel, para] = chave.split("|");
      const lista =
        areas.length <= 1
          ? areas[0]
          : `${areas.slice(0, -1).join(", ")} e ${areas[areas.length - 1]}`;
      return `A ${responsavel} é a responsável ${lista}${para ? ` da ${para}` : ""}.`;
    })
    .join(" ");
}

/** Quantas mensagens anteriores vão ao modelo quando a pergunta depende do histórico. */
export const MENSAGENS_DE_CONTINUIDADE = 6;

/**
 * Histórico SELETIVO: a mensagem atual sempre; as anteriores (limpas) só quando a mensagem depende
 * delas. O histórico gravado e mostrado ao usuário nunca é apagado.
 */
export function selecionarHistorico(
  mensagens: MensagemMotor[],
  depende: boolean,
): MensagemMotor[] {
  const atual = mensagens.at(-1);
  if (!atual) return [];
  if (!depende) return [atual];
  return [
    ...historicoParaModelo(mensagens.slice(0, -1)).slice(
      -MENSAGENS_DE_CONTINUIDADE,
    ),
    atual,
  ];
}

// ---------------------------------------------------------------------------------------------
// Coerência com os REGISTROS recuperados (2026-12-06, relatório do Codex): depois de o Jardis listar um
// fornecedor, o 2B complementou "Não há registros de fornecedores registrados no sistema" (causa
// comprovada: o bloco "(sem dados comerciais registrados)" era lido como ausência de registros). Uma
// frase do modelo que NEGA DE FORMA GLOBAL a existência de registros de um tipo que o Jardis recuperou
// neste turno é descartada. Ausência ESPECÍFICA ("não há registro do prazo de entrega") continua: é a
// lacuna legítima que o modelo deve apontar. Vale para todos os tipos de entidade (não só fornecedores).
// ---------------------------------------------------------------------------------------------

/** Palavras com que o modelo se refere a cada tipo de entidade (com plural e acentos opcionais). */
const PALAVRAS_DO_TIPO_NA_RESPOSTA: Partial<Record<string, string>> = {
  fornecedor: "fornecedor(?:es)?|distribuidor(?:a|as|es)?",
  produto: "produtos?|itens|item|kits?|pe[çc]as?",
  contato: "contatos?|e-?mails?|telefones?",
  cotacao: "cota[çc](?:ão|ao|ões|oes)|or[çc]amentos?",
  negociacao: "negocia[çc](?:ão|ao|ões|oes)",
  compra: "compras?|pedidos?",
  catalogo: "cat[áa]logos?",
  procedimento: "procedimentos?|regras?",
  pessoa: "pessoas?",
  cliente: "clientes?",
  servico: "servi[çc]os?",
};
const GENERICOS =
  "registros?|informa[çc](?:ão|ao|ões|oes)|dados|conhecimentos?";

/**
 * Expressão das frases que negam globalmente os registros dos tipos presentes, ou null sem registros.
 * "Não há registros de fornecedores", "nenhum fornecedor registrado", "não existem dados…" → descartadas;
 * "não há registro do prazo", "não há informação sobre o preço" → mantidas (alvo específico).
 */
export function negacaoDosRegistros(tiposPresentes: string[]): RegExp | null {
  if (!tiposPresentes.length) return null;
  const tipos = [
    ...new Set(
      tiposPresentes
        .map((t) => PALAVRAS_DO_TIPO_NA_RESPOSTA[t])
        .filter((x): x is string => !!x),
    ),
  ].join("|");
  const alvo = tipos ? `${GENERICOS}|${tipos}` : GENERICOS;
  // "de/do/da/sobre" + palavra que NÃO é um dos tipos presentes = ausência específica (mantida).
  const especifico = `\\s+(?:d[eoa]s?|sobre|para)\\s+(?:[oa]s?\\s+|este|esta|esse|essa)?(?!(?:${alvo})\\b)\\p{L}`;
  return new RegExp(
    `(?:\\bn[ãa]o\\s+(?:h[áa]|existem?|encontrei|encontramos|constam?|tenho|temos|possu\\p{L}*|foi\\s+\\p{L}+|foram\\s+\\p{L}+)|\\bnenhum[a]?|\\binexist\\p{L}*)\\s+(?:\\p{L}+\\s+){0,3}?(?:${alvo})\\b(?!${especifico})`,
    "iu",
  );
}

/**
 * Filtro da saída do modelo num turno (texto e voz), o MESMO para a Home e o Admin: por frase quando há
 * pedido de ação/registro ou frases a descartar (responsável dito pelo código, negação dos registros
 * recuperados); senão, só a primeira frase é verificada (sem atrasar o 1º segmento da voz).
 */
export function filtroDoTurno(
  emitir: (delta: string) => void,
  p: { filtrarPorFrase: boolean; descartar?: RegExp[] },
) {
  return p.filtrarPorFrase || p.descartar?.length
    ? filtroDeAlegacoesPorFrase(emitir, p.descartar ?? [])
    : filtroDeAlegacoes(emitir);
}

/**
 * Frase do modelo que afirma ter algo na MEMÓRIA ou que algo foi guardado/memorizado. Causa comprovada
 * (validação manual de 2026-12-07): com nada registrado nem recuperado, o 2B respondeu que os itens
 * "foram identificados e estão disponíveis na minha memória". Quem diz o que está registrado é o código;
 * num turno empresarial sem registro gravado, essa frase é descartada.
 */
export const AFIRMACAO_DE_MEMORIA =
  /\b((n|d)a minha memória|(n|d)a memória do jardis|(em|na) minha base|memorizei|guardei|armazenei|(está|estão|ficou|ficaram|foi|foram)\s+(salv|guardad|armazenad|memorizad|registrad|cadastrad)[oa]s?)\b/i;
