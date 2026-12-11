import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { comEscopo, type EscopoBanco, obterBanco } from "@/db/connection";
import {
  agentes as tabelaAgentes,
  contextos,
  conversas,
  mensagens,
  perfisPlataforma,
  tarefas,
  vinculosContexto,
} from "@/db/schema";
import type { Permissao } from "@/features/autenticacao/constants/permissoes";
import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import { ferramentasJardis } from "@/features/pesquisa/lib/ferramentas-agente";
import { ferramentasComWebSearch } from "@/features/pesquisa/lib/openai-web-search";
import {
  type AgenteIA,
  agenteIA,
} from "@/features/plataforma/constants/configuracoes";
import { lerConfiguracao } from "@/features/plataforma/lib/configuracoes-servidor";

import type {
  ContextoExecucao,
  ExperienciaAprovada,
  ResultadoAgente,
} from "../types/agente";
import { experienciasAprovadas } from "./experiencias";
import { type FerramentasAgente } from "./ferramentas";
import { criarModeloDoAgente } from "./modelo-agente";
import { definicaoDoAgente } from "./registro";
import { criarTarefa, type OrigemTarefa, registrarEvento } from "./tarefas";

// Executor de tarefas (Etapa 12.1), no processo do servidor Next.js — como o laço do Obsidian.
// Fila no PostgreSQL (jardis_reivindicar_tarefa: FOR UPDATE SKIP LOCKED), UMA tarefa por vez (o modelo
// local é um só), escopo RLS do solicitante em cada gravação, sinal de vida, cancelamento entre etapas,
// limite de tempo e de recursos, e recuperação de tarefas interrompidas (nunca viram "concluída").

const INTERVALO_MS = 3_000;
const SINAL_MS = 10_000;
const INTERROMPIDA_APOS_S = 90;
const MAX_TENTATIVAS = 2;

class Cancelada extends Error {}
class TempoEsgotado extends Error {}
class LimiteAtingido extends Error {}

type Execucao = { id: string; solicitanteId: string; contextoId: string };

async function permissoesDoSolicitante(
  escopo: EscopoBanco,
  contextoId: string,
) {
  return comEscopo(escopo, async (tx) => {
    const [perfil] = await tx
      .select({ papel: perfisPlataforma.papel, ativo: perfisPlataforma.ativo })
      .from(perfisPlataforma)
      .where(eq(perfisPlataforma.usuarioId, escopo.usuarioId!));
    const [vinculo] = await tx
      .select({ papel: vinculosContexto.papel })
      .from(vinculosContexto)
      .where(
        and(
          eq(vinculosContexto.usuarioId, escopo.usuarioId!),
          eq(vinculosContexto.contextoId, contextoId),
          eq(vinculosContexto.ativo, true),
        ),
      );
    if (!perfil?.ativo) return new Set<Permissao>();
    return permissoesEfetivas(perfil.papel, vinculo?.papel ?? null);
  });
}

/** Devolve um texto à conversa de origem (resultado ou falha), no escopo dessa conversa. */
async function avisarConversa(
  usuarioId: string,
  origem: OrigemTarefa,
  tarefa: { id: string; agente: string; estado: string; continua?: boolean },
  conteudo: string,
) {
  if (!origem) return;
  const escopo: EscopoBanco = origem.conversaContextoId
    ? { usuarioId, contextoId: origem.conversaContextoId, modo: "contexto" }
    : { usuarioId, contextoId: null, modo: "geral" };
  try {
    await comEscopo(escopo, async (tx) => {
      await tx.insert(mensagens).values({
        conversaId: origem.conversaId,
        contextoId: origem.conversaContextoId,
        papel: "assistente",
        conteudo,
        origem: "texto",
        estado: "concluida",
        metadados: { modo: "tarefa", tarefa },
      });
      await tx
        .update(conversas)
        .set({ atualizadoEm: new Date() })
        .where(eq(conversas.id, origem.conversaId));
    });
  } catch (erro) {
    console.error("[agentes] aviso na conversa", (erro as Error).message);
  }
}

/** Reivindica e executa UMA tarefa pendente. Devolve o id executado (ou null se a fila está vazia). */
export async function executarProximaTarefa(
  ferramentas: FerramentasAgente = ferramentasJardis,
): Promise<string | null> {
  const r = await obterBanco().execute<{
    id: string;
    solicitante_id: string;
    contexto_id: string;
  }>(sql`select * from jardis_reivindicar_tarefa()`);
  const linha = r.rows[0];
  if (!linha?.id) return null;
  await executar(
    {
      id: linha.id,
      solicitanteId: linha.solicitante_id,
      contextoId: linha.contexto_id,
    },
    ferramentas,
  );
  return linha.id;
}

async function executar(e: Execucao, ferramentas: FerramentasAgente) {
  const escopo: EscopoBanco = {
    usuarioId: e.solicitanteId,
    contextoId: e.contextoId,
    modo: "contexto",
  };
  const ref = { id: e.id, contextoId: e.contextoId };
  const gravar = (fn: Parameters<typeof comEscopo>[1]) => comEscopo(escopo, fn);
  const carregado = await gravar(async (tx) => {
    const [t] = await tx.select().from(tarefas).where(eq(tarefas.id, e.id));
    const [c] = await tx
      .select({ id: contextos.id, slug: contextos.slug, nome: contextos.nome })
      .from(contextos)
      .where(eq(contextos.id, e.contextoId));
    const [cfg] = t
      ? await tx
          .select()
          .from(tabelaAgentes)
          .where(eq(tabelaAgentes.slug, t.agente))
      : [];
    // Experiência profissional aprovada, no escopo do solicitante (RLS: nunca de empresa que ele não vê).
    const experiencias = t ? await experienciasAprovadas(tx, t.agente) : [];
    return { t, c, cfg, experiencias };
  });
  const { t, c, cfg, experiencias } = carregado as {
    t?: typeof tarefas.$inferSelect;
    c?: { id: string; slug: string; nome: string };
    cfg?: typeof tabelaAgentes.$inferSelect;
    experiencias: ExperienciaAprovada[];
  };
  if (!t || !c) {
    // Invisível pelo RLS do solicitante: perdeu o acesso depois de pedir → falha, sem executar nada.
    await obterBanco().execute(
      sql`select jardis_encerrar_tarefa_sem_acesso(${e.id})`,
    );
    return;
  }
  const origem = (t.parametros as { origem?: OrigemTarefa }).origem ?? null;
  const finalizar = async (
    estado: "concluida" | "falhou" | "cancelada",
    dados: {
      resultado?: ResultadoAgente;
      erro?: string;
      modelo?: string | null;
    },
  ) => {
    await gravar(async (tx) => {
      await tx
        .update(tarefas)
        .set({
          estado,
          concluidaEm: new Date(),
          sinalEm: new Date(),
          etapaAtual: null,
          ...(dados.resultado ? { resultado: dados.resultado } : {}),
          ...(dados.erro ? { erro: dados.erro } : {}),
          ...(dados.modelo !== undefined ? { modelo: dados.modelo } : {}),
        })
        .where(eq(tarefas.id, e.id));
      await registrarEvento(
        tx,
        ref,
        estado,
        estado === "concluida"
          ? "Tarefa concluída."
          : estado === "cancelada"
            ? "Tarefa cancelada; nada foi concluído."
            : `Tarefa falhou: ${dados.erro}`,
      );
    });
  };

  const def = definicaoDoAgente(t.agente);
  if (!def)
    return finalizar("falhou", { erro: `Agente ${t.agente} não existe.` });
  // O agente nunca tem mais permissões que o solicitante: conferidas de novo NA EXECUÇÃO.
  const permissoes = await permissoesDoSolicitante(escopo, e.contextoId);
  const faltam = [
    "tarefas:solicitar" as const,
    ...def.permissoesExigidas,
  ].filter((p) => !permissoes.has(p));
  if (faltam.length) {
    await finalizar("falhou", { erro: `Sem permissão: ${faltam.join(", ")}.` });
    return;
  }
  const entrada = def.parametros.safeParse(
    (t.parametros as { entrada?: unknown }).entrada,
  );
  if (!entrada.success) {
    await finalizar("falhou", {
      erro: "Entrada da tarefa inválida para o agente.",
    });
    return;
  }

  // Ferramentas identificadas para ESTA tarefa (central de pesquisa: permissões, franquia, telemetria).
  const infoTarefa = {
    tarefaId: e.id,
    usuarioId: e.solicitanteId,
    contextoId: e.contextoId,
    agente: t.agente,
    conversaId: origem?.conversaId ?? null,
  };
  const ferramentasCentral =
    ferramentas.paraTarefa?.(infoTarefa) ?? ferramentas;
  // Inteligência e ferramenta de pesquisa do agente (Configurações; padrão: Qwen local + central).
  // Trocar o modelo não muda ficha, instruções, conhecimento nem permissões: só quem propõe.
  const ia: AgenteIA = agenteIA(
    await lerConfiguracao(e.solicitanteId, "agentes").catch(() => ({})),
    t.agente,
  );
  const avisarIA = (descricao: string, dados?: object) =>
    gravar((tx) =>
      registrarEvento(tx, ref, "inteligencia", descricao, dados ?? {}),
    ) as Promise<void>;
  const ferramentasTarefa =
    ia.pesquisa === "openai_web_search" && def.ferramentas.includes("busca_web")
      ? ferramentasComWebSearch(ferramentasCentral, ia, infoTarefa, avisarIA)
      : ferramentasCentral;

  const controle = new AbortController();
  let motivoParada: "cancelada" | "tempo" | null = null;
  const parar = (m: "cancelada" | "tempo") => {
    if (!motivoParada) motivoParada = m;
    controle.abort();
  };
  const relogio = setTimeout(
    () => parar("tempo"),
    def.limites.maxSegundos * 1000,
  );
  // Sinal de vida + leitura do pedido de cancelamento.
  const vida = setInterval(() => {
    void gravar(async (tx) => {
      const [x] = await tx
        .update(tarefas)
        .set({ sinalEm: new Date() })
        .where(eq(tarefas.id, e.id))
        .returning({ cancelar: tarefas.cancelamentoSolicitado });
      if (x?.cancelar) parar("cancelada");
    }).catch(() => undefined);
  }, SINAL_MS);
  // Limite de consultas por tarefa configurável (Configurações → Pesquisa), nunca acima do do agente.
  let limites = def.limites;
  if (def.ferramentas.includes("busca_web")) {
    const cfgPesquisa = await lerConfiguracao(
      e.solicitanteId,
      "pesquisa",
    ).catch(() => null);
    if (cfgPesquisa)
      limites = {
        ...limites,
        maxBuscas: Math.min(limites.maxBuscas, cfgPesquisa.consultasPorTarefa),
      };
  }
  const usados = { busca: 0, pagina: 0, modelo: 0 };
  const maximos = {
    busca: limites.maxBuscas,
    pagina: limites.maxPaginas,
    modelo: limites.maxChamadasModelo,
  };
  let modelo: string | null = null;

  const conferirParada = async () => {
    const [x] = (await gravar((tx) =>
      tx
        .select({ cancelar: tarefas.cancelamentoSolicitado })
        .from(tarefas)
        .where(eq(tarefas.id, e.id)),
    )) as { cancelar: boolean }[];
    if (x?.cancelar) parar("cancelada");
    if (motivoParada === "cancelada") throw new Cancelada();
    if (motivoParada === "tempo") throw new TempoEsgotado();
  };

  const ctx: ContextoExecucao<unknown> = {
    tarefaId: e.id,
    contexto: c,
    parametros: entrada.data,
    ferramentas: ferramentasTarefa,
    sinal: controle.signal,
    limites,
    experiencias,
    async etapa(nome, fn) {
      await conferirParada();
      const t0 = Date.now();
      await gravar(async (tx) => {
        await tx
          .update(tarefas)
          .set({ etapaAtual: nome, sinalEm: new Date() })
          .where(eq(tarefas.id, e.id));
        await registrarEvento(tx, ref, "etapa_inicio", nome);
      });
      const r = await fn();
      await conferirParada();
      await gravar(async (tx) => {
        await tx
          .update(tarefas)
          .set({
            etapasConcluidas: sql`${tarefas.etapasConcluidas} + 1`,
            sinalEm: new Date(),
          })
          .where(eq(tarefas.id, e.id));
        await registrarEvento(tx, ref, "etapa_fim", nome, {
          ms: Date.now() - t0,
        });
      });
      return r;
    },
    evento: (tipo, descricao, dados) =>
      gravar((tx) =>
        registrarEvento(tx, ref, tipo, descricao, dados ?? {}),
      ) as Promise<void>,
    consumir(recurso) {
      usados[recurso]++;
      if (usados[recurso] > maximos[recurso])
        throw new LimiteAtingido(
          `Limite de ${recurso} da tarefa atingido (${maximos[recurso]}).`,
        );
    },
    usouModelo(m) {
      modelo = m;
    },
    modelo: criarModeloDoAgente(ia, infoTarefa, avisarIA),
    resultadoDaTarefa: async (id) => {
      const [x] = (await gravar((tx) =>
        tx
          .select({ resultado: tarefas.resultado })
          .from(tarefas)
          .where(eq(tarefas.id, id)),
      )) as { resultado: unknown }[];
      return x?.resultado ?? null;
    },
  };

  try {
    await gravar(async (tx) => {
      await tx
        .update(tarefas)
        .set({
          estado: "execucao",
          etapasPrevistas: def.etapas.length,
          etapasConcluidas: 0,
          sinalEm: new Date(),
        })
        .where(eq(tarefas.id, e.id));
      await registrarEvento(
        tx,
        ref,
        "inicio",
        `Execução iniciada pelo agente ${def.nome}${t.tentativas > 1 ? ` (tentativa ${t.tentativas})` : ""}.`,
        {
          ferramentas: def.ferramentas,
          modeloConfigurado: cfg?.modelo ?? null,
          inteligencia: {
            provedor: ia.provedor,
            modelo: ia.modelo || null,
            pesquisa: ia.pesquisa,
            ...(ia.pesquisa === "openai_web_search" && {
              rotaPesquisa: ia.rotaPesquisa,
              modeloPesquisa: ia.modeloPesquisa || null,
            }),
            alternativa: ia.alternativa,
          },
          limites,
          experienciasAprovadas: experiencias.length,
        },
      );
    });
    const resultado = await def.executar(ctx);
    await conferirParada();
    await finalizar("concluida", { resultado, modelo });
    // Depois de concluída, nada pode rebaixá-la: colaboração e aviso têm o próprio tratamento de erro.
    let continua = false;
    const proxima = resultado.proxima
      ? definicaoDoAgente(resultado.proxima.agente)
      : null;
    if (proxima && resultado.proxima)
      try {
        await gravar(async (tx) => {
          const { tarefa } = await criarTarefa(tx, {
            contextoId: e.contextoId,
            solicitanteId: e.solicitanteId,
            agente: proxima.slug,
            objetivo: resultado.proxima!.objetivo,
            entrada: resultado.proxima!.parametros,
            etapasPrevistas: proxima.etapas.length,
            origem,
            tarefaPaiId: e.id,
          });
          await registrarEvento(
            tx,
            ref,
            "delegacao",
            `Resultado entregue ao agente ${proxima.nome} (tarefa ${tarefa.id}).`,
            { tarefa: tarefa.id },
          );
        });
        continua = true;
      } catch (erro) {
        console.error("[agentes] delegação", (erro as Error).message);
      }
    await avisarConversa(
      e.solicitanteId,
      origem,
      { id: e.id, agente: def.slug, estado: "concluida", continua },
      `${resultado.resumo}${continua ? `\n\nO agente ${proxima!.nome} já está comparando esses resultados; aviso aqui quando terminar.` : ""}`,
    );
  } catch (erro) {
    const estado =
      erro instanceof Cancelada || motivoParada === "cancelada"
        ? "cancelada"
        : "falhou";
    const mensagem =
      estado === "cancelada"
        ? "Cancelada pelo solicitante."
        : erro instanceof TempoEsgotado || motivoParada === "tempo"
          ? `Limite de tempo da tarefa atingido (${def.limites.maxSegundos} s).`
          : (erro as Error).message || "Erro desconhecido.";
    await finalizar(estado, { erro: mensagem, modelo });
    await avisarConversa(
      e.solicitanteId,
      origem,
      { id: e.id, agente: def.slug, estado },
      estado === "cancelada"
        ? `A tarefa “${t.objetivo}” foi cancelada. Nada foi concluído.`
        : `A tarefa “${t.objetivo}” não foi concluída: ${mensagem} Nenhum resultado foi inventado.`,
    );
  } finally {
    clearTimeout(relogio);
    clearInterval(vida);
  }
}

// ---------------------------------------------------------------------------------------------------
const g = globalThis as unknown as {
  __jardisExecutor?: { ocupado: boolean; timer: NodeJS.Timeout };
};

/** Liga o executor no processo do servidor (uma vez). JARDIS_AGENTES=desligado desliga. */
export function iniciarExecutorDeAgentes() {
  if (g.__jardisExecutor || process.env.JARDIS_AGENTES === "desligado") return;
  const estado = {
    ocupado: false,
    timer: undefined as unknown as NodeJS.Timeout,
  };
  g.__jardisExecutor = estado;
  const ciclo = async () => {
    if (estado.ocupado) return;
    estado.ocupado = true;
    try {
      await obterBanco().execute(
        sql`select jardis_recuperar_tarefas_interrompidas(${INTERROMPIDA_APOS_S}, ${MAX_TENTATIVAS})`,
      );
      while (await executarProximaTarefa()) {
        /* uma por vez, até esvaziar a fila */
      }
    } catch (erro) {
      console.error("[agentes] executor", (erro as Error).message);
    } finally {
      estado.ocupado = false;
    }
  };
  estado.timer = setInterval(() => void ciclo(), INTERVALO_MS);
  estado.timer.unref?.();
}
