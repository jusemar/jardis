import "server-only";

import {
  chamarResponses,
  custoResponses,
} from "@/features/motores/lib/cliente-responses";
import { mascarar } from "@/features/motores/lib/envio-minimo";
import { modeloLocalJSON } from "@/features/motores/lib/fila-modelo";
import type { AgenteIA } from "@/features/plataforma/constants/configuracoes";
import {
  autorizarChamadaExterna,
  conciliarChamadaExterna,
} from "@/features/plataforma/lib/chamada-externa";
import {
  estimarCustoUSD,
  extrasGateway,
  URL_PROVEDOR,
} from "@/features/plataforma/lib/provedores-ia";

import type { InfoTarefaFerramentas } from "./ferramentas";

// Inteligência de UM agente numa tarefa: o modelo é substituível e escolhido na configuração do agente
// (Configurações → agente). A ficha, as instruções, a validação e a decisão continuam no CÓDIGO; o modelo
// só PROPÕE (JSON por esquema, validado por Zod pelo chamador). Bloqueio ou falha do modelo pago → Qwen
// local (alternativa "local") ou só a análise determinística ("nenhuma"); nunca outro modelo pago.

export type PedidoModeloAgente = {
  instrucoes: string;
  entrada: string;
  esquema: object;
  sinal?: AbortSignal;
};
export type RespostaModeloAgente = {
  saida: unknown;
  modelo: string;
  ms: number;
  provedor: string;
};
export type ModeloAgente = (
  p: PedidoModeloAgente,
) => Promise<RespostaModeloAgente>;

/** Teto de saída por proposta (as propostas são JSON curtos). */
const MAX_SAIDA = 600;

export function criarModeloDoAgente(
  cfg: AgenteIA,
  /** tarefaId null só na avaliação comparativa (scripts/avaliacao/comparar-modelos.ts). */
  info: Omit<InfoTarefaFerramentas, "tarefaId"> & { tarefaId: string | null },
  avisar: (descricao: string, dados?: object) => Promise<void>,
  deps: { buscar?: typeof fetch; local?: typeof modeloLocalJSON } = {},
): ModeloAgente {
  const local = deps.local ?? modeloLocalJSON;
  const viaLocal = async (p: PedidoModeloAgente) => {
    const m = await local({
      ...p,
      ...(cfg.provedor === "ollama" && cfg.modelo
        ? { modelo: cfg.modelo }
        : {}),
    });
    return { ...m, provedor: "ollama" };
  };
  if (cfg.provedor === "ollama") return viaLocal;

  const provedor = cfg.provedor;
  let avisado = false;
  const alternativa = async (p: PedidoModeloAgente, motivo: string) => {
    // Um aviso por tarefa (não repete a cada página).
    if (!avisado) {
      avisado = true;
      await avisar(
        cfg.alternativa === "local"
          ? `Modelo ${provedor}/${cfg.modelo || "?"} não usado (${motivo}); segui com o modelo local gratuito.`
          : `Modelo ${provedor}/${cfg.modelo || "?"} não usado (${motivo}); segui só com a análise determinística.`,
        { provedor, modelo: cfg.modelo, motivo },
      );
    }
    if (cfg.alternativa === "local") return viaLocal(p);
    throw new Error(`modelo do agente indisponível: ${motivo}`);
  };

  return async (p) => {
    // Envio mínimo: a página é pública, mas contatos pessoais e segredos são mascarados (o código extrai
    // contatos sozinho; o modelo não precisa deles para classificar).
    const entrada = mascarar(p.entrada).texto;
    const a = await autorizarChamadaExterna({
      ...info,
      provedor,
      modelo: cfg.modelo,
      limiteAgenteUSD: cfg.limitePorTarefaUSD,
      valorUSD: (preco) =>
        estimarCustoUSD(
          [
            { papel: "sistema", conteudo: p.instrucoes },
            { papel: "usuario", conteudo: entrada },
          ],
          MAX_SAIDA,
          preco,
        ),
    });
    if (!a.ok) return alternativa(p, a.motivo);
    const t0 = Date.now();
    try {
      const r = await chamarResponses({
        urlBase: URL_PROVEDOR[provedor],
        chave: a.chave,
        modelo: cfg.modelo,
        instrucoes: p.instrucoes,
        entrada,
        sinal: p.sinal,
        maxSaida: MAX_SAIDA,
        // O raciocínio conta no limite de saída (Meta: Muse Ember raciocina em "max" por padrão).
        raciocinio: "low",
        esquema: { nome: "proposta_agente", schema: p.esquema },
        ...(provedor === "vercel" && { extras: extrasGateway(cfg.modelo) }),
        buscar: deps.buscar,
      });
      await conciliarChamadaExterna(info.usuarioId, a, {
        ok: true,
        latenciaMs: r.ms,
        uso: r.uso,
        custoUSD: custoResponses(r.uso, 0, {
          ...a.preco,
          pesquisaPorMilUSD: null,
        }),
        idExterno: r.id,
        detalhe: { uso: "proposta_agente" },
      });
      let saida: unknown = null;
      try {
        saida = JSON.parse(r.texto);
      } catch {
        saida = null;
      }
      return { saida, modelo: r.modelo, ms: r.ms, provedor };
    } catch (erro) {
      await conciliarChamadaExterna(info.usuarioId, a, {
        ok: false,
        latenciaMs: Date.now() - t0,
        custoUSD: null,
        detalhe: {
          erro: (erro as Error).message,
          erroProvedor: (erro as { detalhe?: unknown }).detalhe ?? null,
        },
      }).catch(() => undefined);
      return alternativa(p, `falha: ${(erro as Error).message}`);
    }
  };
}
