import "server-only";

import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import type { ContextoAutorizado } from "@/features/autenticacao/queries/obter-acesso";
import {
  contextosMencionados,
  responsaveisPeloDominio,
} from "@/features/conhecimento/lib/interpretar";
import { normalizar } from "@/features/conhecimento/lib/texto";

import type { DefinicaoAgente } from "../types/agente";
import { AGENTES } from "./registro";

// Orquestrador (Etapa 12.1): reconhece um pedido de TRABALHO para um agente, escolhe o agente, o
// contexto autorizado e monta a entrada validada. Determinístico e baseado nos dados de cada agente
// (verbos × objetos), sem depender de o modelo pequeno produzir JSON perfeito. Hipóteses, perguntas
// sobre o passado ("você já pesquisou…?") e informações ("a Horizonte é fornecedora…") não criam tarefas.

export type DecisaoOrquestrador =
  | { tipo: "nenhum" }
  | { tipo: "pergunta"; agente: DefinicaoAgente<unknown>; texto: string }
  | { tipo: "negado"; agente: DefinicaoAgente<unknown>; texto: string }
  | {
      tipo: "tarefa";
      agente: DefinicaoAgente<unknown>;
      contexto: ContextoAutorizado;
      entrada: unknown;
      objetivo: string;
      /** Como o agente entendeu o pedido (premissas), para a resposta imediata. */
      entendimento?: string;
    };

const HIPOTESE_OU_PASSADO =
  /\b(acho que|talvez|se eu|e se|voce ja|ja pesquis|ja procur|pesquisou|procurou|pesquisei|procurei)\b/;
/** Pergunta de orientação ("como procurar fornecedores?", "onde encontrar…?"): conversa, não tarefa. */
const PERGUNTA_DE_ORIENTACAO =
  /^(?:jardis[\s,]+)?(como|por que|porque|o que|qual|quais|quando|onde|vale a pena|e possivel|devo|deveria)\b/;

/**
 * Há um verbo de ação do agente na forma de PEDIDO (imperativo ou infinitivo: "pesquise", "busque",
 * "procurar", "descubra", "você pode levantar…")? Relatos ("encontrei", "pesquisou") não contam.
 */
function pedeAcao(n: string, verbos: string[]) {
  return verbos.some((v) =>
    new RegExp(`\\b${v}(e|a|ar|er|ir|ie|ue|uem|em|ra|)\\b`).test(n),
  );
}

/** Pergunta que é pedido ("quem vende colchões no atacado?") e não consulta a registros do Jardis. */
const REFERE_REGISTROS =
  /\b(registrad\w*|cadastrad\w*|nosso|nossa|nossos|nossas|meu|minha|meus|minhas|temos|ja|atual\w*|conhecid\w*|anotad\w*)\b/;
function perguntaQuePede(n: string, perguntas: string[] = []) {
  const sem = n.replace(/^jardis\s+/, "");
  return (
    perguntas.some((q) => sem.startsWith(q) && sem.length > q.length + 3) &&
    !REFERE_REGISTROS.test(sem)
  );
}

export function reconhecerAgente(
  texto: string,
): DefinicaoAgente<unknown> | null {
  const n = normalizar(texto);
  if (HIPOTESE_OU_PASSADO.test(n) || PERGUNTA_DE_ORIENTACAO.test(n.trim()))
    return null;
  for (const a of AGENTES as unknown as DefinicaoAgente<unknown>[]) {
    const r = a.reconhecimento;
    if (!r) continue;
    const temObjeto = r.objetos.some((o) => new RegExp(`\\b${o}`).test(n));
    if ((temObjeto && pedeAcao(n, r.verbos)) || perguntaQuePede(n, r.perguntas))
      return a;
  }
  return null;
}

/**
 * Decide se a mensagem vira tarefa. O contexto é a empresa citada; sem empresa citada, a responsável
 * pelo domínio do agente (ex.: fornecedores → Nooo). O solicitante precisa de `tarefas:solicitar` e de
 * todas as permissões exigidas pelo agente NAQUELE contexto (o agente nunca recebe mais que ele).
 */
export function decidir(
  texto: string,
  papel: "proprietario" | "usuario_autorizado",
  contextos: ContextoAutorizado[],
): DecisaoOrquestrador {
  const agente = reconhecerAgente(texto);
  if (!agente?.prepararEntrada) return { tipo: "nenhum" };
  const empresas = contextos.filter((c) => c.tipo === "empresa");
  const citada = contextosMencionados(texto, empresas)[0];
  const responsavel = agente.dominios
    .flatMap((d) => responsaveisPeloDominio(d, empresas))
    .at(0);
  const contexto =
    citada ?? responsavel ?? (empresas.length === 1 ? empresas[0] : undefined);
  if (!contexto)
    return {
      tipo: "pergunta",
      agente,
      texto: `Para qual empresa é esta atividade do agente ${agente.nome}? Não criei nenhuma tarefa ainda.`,
    };
  const permissoes = permissoesEfetivas(papel, contexto.papel);
  const faltam = [
    "tarefas:solicitar" as const,
    ...agente.permissoesExigidas,
  ].filter((p) => !permissoes.has(p));
  if (faltam.length)
    return {
      tipo: "negado",
      agente,
      texto: `Você não tem permissão para solicitar o agente ${agente.nome} na ${contexto.nome}. Nenhuma tarefa foi criada.`,
    };
  const preparo = agente.prepararEntrada(texto);
  if ("falta" in preparo)
    return {
      tipo: "pergunta",
      agente,
      texto: `${preparo.falta} Não criei nenhuma tarefa ainda.`,
    };
  const valida = agente.parametros.safeParse(preparo.entrada);
  if (!valida.success)
    return {
      tipo: "pergunta",
      agente,
      texto:
        "Não entendi com segurança o que pesquisar. Pode dizer o produto de outro jeito? Não criei nenhuma tarefa.",
    };
  return {
    tipo: "tarefa",
    agente,
    contexto,
    entrada: valida.data,
    objetivo: preparo.objetivo,
    ...(preparo.entendimento ? { entendimento: preparo.entendimento } : {}),
  };
}
