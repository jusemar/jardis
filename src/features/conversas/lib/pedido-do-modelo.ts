// O MODELO PODE PEDIR UMA PESQUISA (2026-12-13). Quando o código não reconhece sozinho que a mensagem precisa
// da internet, o modelo que já ia responder recebe, na mesma chamada, a opção de escrever só
// "PESQUISAR: <consulta>". O código intercepta a linha (nada aparece nem é falado), confere dados e franquia,
// pesquisa e só então pede a resposta. Não é chamada de ferramenta do provedor (compatibilidade não
// confirmada) nem chamada extra em todo turno: a segunda só existe quando o modelo pede a busca.
// Também aqui: PROMESSAS ("vou pesquisar e te aviso") saem da resposta; nada continua depois do turno.
// Sem "server-only": funções puras, testadas sem rede.
import { normalizar } from "@/features/conhecimento/lib/texto";
import { mascarar } from "@/features/motores/lib/envio-minimo";
import type { MensagemMotor } from "@/features/motores/types/motor";

import {
  type Busca,
  type BuscaAnterior,
  citaEmpresaPropria,
  descreverBusca,
} from "./busca-conversa";
import { consultaDireta, DE_QUEM_FALA, lerPedido } from "./interpretar-turno";

/** Instrução curta, só nos turnos em que a pesquisa é possível e o código não a decidiu. */
export function blocoPesquisaDisponivel(
  anterior: BuscaAnterior | undefined,
): MensagemMotor {
  return {
    papel: "sistema",
    conteudo: `[Pesquisa na internet disponível para esta mensagem]
Se a resposta depender de informação pública que você não sabe com segurança ou que muda com o tempo (empresas, lugares, endereços, telefones, horários, preços, notícias, versões, resultados), responda APENAS com uma linha, sem mais nada:
PESQUISAR: <consulta completa, com o assunto, o lugar e as condições ditas na conversa, sem nomes de pessoas nem dados pessoais>
O Jardis faz a pesquisa na hora e devolve os resultados para você responder. Conversa, explicação, opinião, conselho ou texto que você sabe escrever: responda direto. Pedido pouco claro: faça uma pergunta curta. Nunca prometa pesquisar depois.${
      anterior
        ? `\nPedido anterior nesta conversa: ${descreverBusca(anterior.busca)}. Se a mensagem o corrige ou completa, mantenha o que não mudou; se trata de outro assunto, ignore-o.`
        : ""
    }`,
  };
}

const MARCA = "PESQUISAR:";
const DIRETIVA = /[*_`"“'>\s]{0,10}PESQUISAR[*_`]{0,4}\s{0,4}:[*_`\s]{0,10}/;
/** Nada que possa virar a marca passa disto: o resto segue sem espera. */
const MAX_PENDENTE = 60;

/** Separa a linha "PESQUISAR: …" do texto, mesmo partida em pedaços. O que não é dela segue sem espera. */
export function detectorDePedido(emitir: (delta: string) => void) {
  let pendente = "";
  let consulta: string | null = null;
  let iniciou = false;
  /** Fim do texto que ainda pode ser o começo da marca. */
  const inicioPossivel = () => {
    if (pendente.length > MAX_PENDENTE) return pendente.length;
    const m = /[*_`"“'>\s]{0,10}([A-Z]{0,10})[*_`]{0,4}\s{0,4}$/.exec(pendente);
    // Só marcação no começo da resposta ("**") ainda pode virar a marca; no meio do texto, segue sem espera.
    if (!m || (!m[1] && (m.index > 0 || iniciou))) return pendente.length;
    return MARCA.startsWith(m[1]!) ? m.index : pendente.length;
  };
  return {
    adicionar(delta: string) {
      if (consulta !== null) {
        consulta += delta;
        return;
      }
      pendente += delta;
      const m = DIRETIVA.exec(pendente);
      if (m) {
        if (m.index) emitir(pendente.slice(0, m.index));
        consulta = pendente.slice(m.index + m[0].length);
        pendente = "";
        return;
      }
      const corte = inicioPossivel();
      if (corte) {
        iniciou ||= /[\p{L}\d]/u.test(pendente.slice(0, corte));
        emitir(pendente.slice(0, corte));
      }
      pendente = pendente.slice(corte);
    },
    concluir() {
      if (pendente) emitir(pendente);
      pendente = "";
    },
    /** A consulta pedida (uma linha, sem marcação), ou null. */
    consulta() {
      const linha = (consulta ?? "")
        .split(/\n/)[0]!
        .replace(/[<>*_`"“”[\]]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 200);
      return linha.length >= 3 ? linha : null;
    },
    pediu: () => consulta !== null,
  };
}

/** A consulta do modelo em partes, para a continuidade. Empresa própria nunca vai à internet. null = recusada. */
export function buscaDoModelo(
  consulta: string,
  anterior: BuscaAnterior | undefined,
): Busca | null {
  if (
    citaEmpresaPropria(consulta) ||
    DE_QUEM_FALA.test(normalizar(consulta)) ||
    // CPF, e-mail, telefone: a busca não leva dado de ninguém.
    mascarar(consulta).mascarados
  )
    return null;
  const lida = lerPedido(
    consultaDireta(consulta) || consulta,
    anterior?.busca.lugares[0]?.uf,
  );
  return (
    lida ?? {
      quem: consulta.slice(0, 80),
      produto: null,
      itens: [],
      finalidade: null,
      restricoes: [],
      lugares: [],
    }
  );
}

// ---- promessas ------------------------------------------------------------------------------------

const VERBO =
  "(?:pesquis|busca|procur|verific|consult|levant|checa|confer|foca|apura|investig|localiz|encontr|identific|reun|retorn|avis|volt)";
const FAZENDO =
  "(?:ja|agora|entao|te|lhe|me|so|nisso|nesse|nessa|fazer|realizar|iniciar|comecar|continuar|a|uma|essa|esta|nova|aqui|rapidamente|mesmo)";
/**
 * O ASSISTENTE anuncia trabalho futuro ou em segundo plano: nada disso acontece depois da resposta. Instruções ao
 * usuário ("aguarde 10 minutos e retire do forno") e fatos ("a pesquisa está em andamento na Fiocruz") ficam.
 */
const PROMESSA = new RegExp(
  [
    `\\b(?:vou|irei|estou|estarei|deixa eu|deixe me)(?: ${FAZENDO}){0,4} ${VERBO}\\w*`,
    `\\b(?:pesquisa|busca|procura|verifica|consulta|levanta|retorna|avisa|informa)rei\\b`,
    "\\b(?:te|lhe) (?:aviso|retorno|informo|trago)\\b(?=.*\\b(?:assim que|quando|em breve|logo|depois)\\b|$)",
    "^(?:certo |claro |ok |so )*(?:um|uns|so um) (?:momento|instante|minuto)s?(?: por favor| so| jardis)?$",
    "^(?:certo |claro |ok |por favor )*aguarde(?: so)?(?: um (?:momento|instante|minuto|pouco))?(?: por favor)?$",
    "\\b(?:volto (?:em breve|logo|ja ja|com (?:os|as|o|a) (?:resultado|resposta|informac)\\w*))\\b",
    "\\b(?:criei|abri|iniciei|comecei|gerei|registrei|agendei|deixei)\\b.*\\b(?:tarefa|pesquisa|busca|segundo plano)\\b",
    "\\b(?:em|numa|como) (?:uma )?tarefa separada\\b|\\btarefa (?:foi )?(?:criada|iniciada|aberta)\\b",
    "\\b(?:a|sua|minha|essa) (?:pesquisa|busca) (?:ja )?(?:sera (?:feita|realizada|iniciada)|esta em andamento|foi iniciada|comecou)(?: agora| e (?:te|eu|ja)\\b.*)?$",
    "\\bassim que eu (?:tiver|terminar|concluir|encontrar|receber)\\b",
  ].join("|"),
);
export const ehPromessa = (frase: string) => {
  const n = normalizar(frase);
  return (
    PROMESSA.test(n.replace(/[^a-z0-9?]+/g, " ").trim()) &&
    !/\b(?:voce|se quiser|posso|caso queira)\b.*\?\s*$/.test(n)
  );
};

const PALAVRAS_DE_ESPERA = 6;
const FIM_DE_FRASE = /[.!?…](?=\s)|\n/;
const SUSPEITA =
  /\b(?:vou|irei|estou|estarei|deixa|deixe|aguarde|momento|instantes?|criei|abri|iniciei|comecei|gerei|agendei|deixei|tarefa|pesquisa|busca|aviso|retorno|volto|assim que|\w+(?:rei|remos))\b/;

/**
 * Tira as promessas da saída do modelo. Cada frase espera só as primeiras palavras: sem sinal de promessa
 * ela segue em tempo real; com sinal, espera o fim e é conferida inteira.
 */
export function filtroDePromessas(emitir: (delta: string) => void) {
  let frase = "";
  let livre = false;
  let retiradas = 0;
  const fechar = (f: string) => {
    if (ehPromessa(f)) retiradas++;
    else if (f) emitir(f);
  };
  const processar = () => {
    for (;;) {
      const fim = FIM_DE_FRASE.exec(frase);
      if (livre) {
        if (!fim) {
          if (frase) emitir(frase);
          frase = "";
          return;
        }
        emitir(frase.slice(0, fim.index + 1));
        frase = frase.slice(fim.index + 1);
        livre = false;
        continue;
      }
      if (fim) {
        fechar(frase.slice(0, fim.index + 1));
        frase = frase.slice(fim.index + 1);
        continue;
      }
      const completas = frase.trimStart().split(/\s+/).length - 1;
      if (completas < PALAVRAS_DE_ESPERA || SUSPEITA.test(normalizar(frase)))
        return;
      livre = true;
    }
  };
  return {
    adicionar(delta: string) {
      frase += delta;
      processar();
    },
    concluir() {
      if (frase) fechar(frase);
      frase = "";
    },
    retiradas: () => retiradas,
  };
}

/** Sobrou resposta de verdade, ou só um "Claro!" antes da promessa retirada? */
export const temConteudo = (texto: string) =>
  (texto.match(/[\p{L}\d]{2,}/gu) ?? []).length >= 5;
