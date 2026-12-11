import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { type BancoJardis, comEscopo } from "@/db/connection";
import { consumoServicos } from "@/db/schema";
import type { UsoTokens } from "@/features/motores/types/motor";

import type { PrecoModelo } from "../constants/configuracoes";
import {
  escopoPlataforma,
  lerConfiguracao,
  obterCredencial,
} from "./configuracoes-servidor";
import { precoDe, type ProvedorRemoto } from "./provedores-ia";

// PORTÃO das chamadas externas dos AGENTES (modelo e OpenAI Web Search). Reaproveita o mesmo controle
// das conversas: autorização do provedor, credencial própria no cofre, preço válido com fonte, classes de
// dados, chave geral de serviços pagos e reserva atômica (jardis_reservar_orcamento: por solicitação,
// por tarefa, diário e mensal). Acrescenta o teto do AGENTE por tarefa. Qualquer falta → bloqueio com
// motivo; nunca outra chamada paga no lugar.

export type PedidoChamadaExterna = {
  usuarioId: string;
  contextoId: string;
  /** null = avaliação comparativa fora de tarefa (teto do agente vale por dia, para o agente informado). */
  tarefaId: string | null;
  agente: string;
  provedor: ProvedorRemoto;
  modelo: string;
  /** Estimativa CONSERVADORA (teto) desta chamada. */
  valorUSD: (preco: PrecoModelo) => number;
  /** Teto do agente por tarefa (configuração do agente). 0 = nenhuma chamada paga. */
  limiteAgenteUSD: number;
  /** Exige preço da ferramenta de pesquisa (web search) registrado. */
  exigePrecoPesquisa?: boolean;
  db?: BancoJardis;
};

export type ChamadaAutorizada = {
  ok: true;
  chave: string;
  preco: PrecoModelo;
  reservaId: string;
  valorUSD: number;
};
export type ChamadaBloqueada = { ok: false; motivo: string };

export async function autorizarChamadaExterna(
  p: PedidoChamadaExterna,
): Promise<ChamadaAutorizada | ChamadaBloqueada> {
  const nao = (motivo: string): ChamadaBloqueada => ({ ok: false, motivo });
  if (!p.modelo) return nao("modelo não configurado para o agente");
  const cfg = await lerConfiguracao(p.usuarioId, "ia", p.db);
  if (!cfg.autorizados[p.provedor])
    return nao(`${p.provedor} não autorizado pelo proprietário`);
  // Páginas e consultas de fornecedores são dados PÚBLICOS; conhecimento das empresas nunca vai junto.
  if (!cfg.dadosPermitidos.includes("publico"))
    return nao("dados públicos não autorizados a sair do servidor");
  const preco = precoDe(cfg, p.provedor, p.modelo);
  if (!preco)
    return nao(
      `preço de ${p.provedor}/${p.modelo} sem fonte registrada, zerado ou vencido`,
    );
  if (p.exigePrecoPesquisa && !preco.pesquisaPorMilUSD)
    return nao("preço da ferramenta de pesquisa não registrado");
  if (p.limiteAgenteUSD <= 0)
    return nao("o agente não tem limite financeiro por tarefa (US$ 0)");
  const valor = p.valorUSD(preco);
  if (!(valor > 0)) return nao("custo estimado desconhecido");
  const chave = await obterCredencial(p.usuarioId, p.provedor, p.db);
  if (!chave) return nao(`sem credencial própria de ${p.provedor} no cofre`);

  const r = await comEscopo(
    escopoPlataforma(p.usuarioId),
    async (tx) => {
      // Teto do agente: gasto da tarefa (reservas abertas + estimados) + esta chamada.
      const [g] = await tx
        .select({
          total: sql<string>`coalesce(sum(coalesce(${consumoServicos.custoEstimado}, ${consumoServicos.custoReservado})), 0)`,
        })
        .from(consumoServicos)
        .where(
          and(
            p.tarefaId
              ? eq(consumoServicos.tarefaId, p.tarefaId)
              : and(
                  eq(consumoServicos.agente, p.agente),
                  sql`${consumoServicos.ocorridoEm} >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'`,
                ),
            sql`${consumoServicos.estado} in ('reservada', 'sucesso', 'falha')`,
          ),
        );
      if (Number(g?.total ?? 0) + valor > p.limiteAgenteUSD)
        return { id: null, motivo: "limite_do_agente_por_tarefa" };
      const x = await tx.execute<{ id: string | null; motivo: string | null }>(
        sql`select * from jardis_reservar_orcamento(
          'ia', ${p.provedor}, ${p.modelo}, ${valor.toFixed(6)}::numeric,
          ${p.contextoId}::uuid, ${p.agente}, ${p.tarefaId}::uuid, null::uuid)`,
      );
      return x.rows[0] ?? { id: null, motivo: "reserva recusada" };
    },
    p.db,
  );
  if (!r.id) return nao(`orçamento: ${r.motivo ?? "reserva recusada"}`);
  return { ok: true, chave, preco, reservaId: r.id, valorUSD: valor };
}

/**
 * Conciliação da reserva com o uso INFORMADO pelo provedor. Sem uso informado: sucesso fica com o valor
 * reservado (conservador); falha sem uso informado continua contando o valor reservado no gasto
 * (jardis_gasto_usd), também por conservadorismo. Tokens de raciocínio ficam só no
 * detalhe: já estão incluídos na saída (não são somados de novo).
 */
export async function conciliarChamadaExterna(
  usuarioId: string,
  a: ChamadaAutorizada,
  r: {
    ok: boolean;
    latenciaMs: number;
    uso?: UsoTokens & { raciocinio?: number };
    custoUSD: number | null;
    pesquisas?: number;
    mecanismo?: string;
    idExterno?: string | null;
    detalhe?: Record<string, unknown>;
  },
  db?: BancoJardis,
) {
  await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .update(consumoServicos)
        .set({
          estado: r.ok ? "sucesso" : "falha",
          latenciaMs: r.latenciaMs,
          tokensEntrada: r.uso?.entrada ?? null,
          tokensSaida: r.uso?.saida ?? null,
          tokensCache: r.uso?.cache ?? null,
          ...(r.pesquisas !== undefined && { pesquisas: r.pesquisas }),
          ...(r.mecanismo && { mecanismo: r.mecanismo }),
          ...(r.custoUSD !== null
            ? { custoEstimado: r.custoUSD.toFixed(6) }
            : r.ok
              ? { custoEstimado: sql`${consumoServicos.custoReservado}` }
              : {}),
          precoRef: {
            fonte: a.preco.fonte,
            versao: a.preco.versao,
            atualizadoEm: a.preco.atualizadoEm,
            modalidade: a.preco.modalidade,
          },
          detalhe: {
            ...r.detalhe,
            usoInformado: !!r.uso,
            ...(r.uso?.raciocinio !== undefined && {
              tokensRaciocinio: r.uso.raciocinio,
            }),
            ...(r.idExterno && { idExterno: r.idExterno }),
          },
        })
        .where(eq(consumoServicos.id, a.reservaId)),
    db,
  );
}

/** Chamadas do Gateway (últimos 30 dias) com id de geração e ainda sem custo oficial (no máx. 50). */
export async function linhasSemCustoOficial(
  usuarioId: string,
  db?: BancoJardis,
) {
  const r = await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx.execute<{ id: string; idExterno: string }>(sql`
        select id, detalhe->>'idExterno' as "idExterno"
          from consumo_servicos
         where provedor = 'vercel' and estado in ('sucesso', 'falha')
           and detalhe->>'idExterno' like 'gen\\_%'
           and detalhe->'custoInformadoUSD' is null
           and ocorrido_em > now() - interval '30 days'
         order by ocorrido_em desc limit 50`),
    db,
  );
  return r.rows;
}

/** O custo informado pelo Gateway SUBSTITUI o estimado (mesma linha; nunca somado em dobro). */
export async function registrarCustoOficial(
  usuarioId: string,
  id: string,
  g: {
    custoUSD: number | null;
    provedorFinal: string | null;
    pesquisasCobradas: number | null;
  },
  db?: BancoJardis,
) {
  if (g.custoUSD == null) return;
  await comEscopo(
    escopoPlataforma(usuarioId),
    (tx) =>
      tx
        .update(consumoServicos)
        .set({
          custoEstimado: g.custoUSD!.toFixed(6),
          cobrada: g.custoUSD! > 0,
          detalhe: sql`${consumoServicos.detalhe} || ${JSON.stringify({
            custoInformadoUSD: g.custoUSD,
            provedorFinal: g.provedorFinal,
            pesquisasCobradas: g.pesquisasCobradas,
          })}::jsonb`,
        })
        .where(eq(consumoServicos.id, id)),
    db,
  );
}

/**
 * O que falta para a inteligência configurada de um agente funcionar DE FATO (sem reservar nada).
 * Mostrado na ficha do agente: nada aparece como operacional sem estar.
 */
export async function pendenciasDoAgente(
  usuarioId: string,
  ia: {
    provedor: "ollama" | ProvedorRemoto;
    modelo: string;
    pesquisa: "central" | "openai_web_search";
    rotaPesquisa: ProvedorRemoto;
    modeloPesquisa: string;
    limitePorTarefaUSD: number;
  },
  modeloPesquisaPadrao: string,
  db?: BancoJardis,
) {
  const [cfg, orc] = await Promise.all([
    lerConfiguracao(usuarioId, "ia", db),
    lerConfiguracao(usuarioId, "orcamento", db),
  ]);
  const faltas = async (
    provedor: ProvedorRemoto,
    modelo: string,
    pesquisa: boolean,
  ) => {
    const f: string[] = [];
    if (!modelo) f.push("modelo não escolhido");
    if (!cfg.autorizados[provedor]) f.push(`${provedor} não autorizado`);
    if (!(await obterCredencial(usuarioId, provedor, db).catch(() => null)))
      f.push(`sem credencial de ${provedor}`);
    const preco = modelo ? precoDe(cfg, provedor, modelo) : null;
    if (modelo && !preco) f.push(`sem preço válido de ${provedor}/${modelo}`);
    if (pesquisa && preco && !preco.pesquisaPorMilUSD)
      f.push("sem preço da web search");
    if (!cfg.dadosPermitidos.includes("publico"))
      f.push("dados públicos não autorizados a sair");
    if (!orc.servicosPagos) f.push("serviços pagos desligados");
    if (orc.limitePorTarefaUSD <= 0) f.push("limite global por tarefa = 0");
    if (ia.limitePorTarefaUSD <= 0) f.push("limite do agente por tarefa = 0");
    return f;
  };
  return {
    modelo:
      ia.provedor === "ollama"
        ? []
        : await faltas(ia.provedor, ia.modelo, false),
    pesquisa:
      ia.pesquisa === "central"
        ? []
        : await faltas(
            ia.rotaPesquisa,
            ia.modeloPesquisa || modeloPesquisaPadrao,
            true,
          ),
  };
}
