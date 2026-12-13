import "server-only";

import { eq, sql } from "drizzle-orm";

import { type BancoJardis, comEscopo } from "@/db/connection";
import { consumoServicos } from "@/db/schema";
import { criarMotorCompativelOpenAI } from "@/features/motores/lib/cliente-compativel-openai";
import {
  classificarDados,
  prepararEnvioExterno,
} from "@/features/motores/lib/envio-minimo";
import { motorOpenJarvis } from "@/features/motores/lib/motor-openjarvis";
import type {
  MensagemMotor,
  MotorInteligencia,
  UsoTokens,
} from "@/features/motores/types/motor";

import type { ConfigIA } from "../constants/configuracoes";
import {
  escopoPlataforma,
  lerConfiguracao,
  listarCredenciais,
  obterCredencial,
} from "./configuracoes-servidor";

// Provedores de IA do Jardis (ADR-002). O Qwen 3.5 2B local (Ollama via executor OpenJarvis) é o
// padrão. Um provedor externo só responde quando TUDO estiver presente: adaptador implementado,
// autorização explícita do proprietário, modelo, credencial própria no cofre, preço com fonte,
// dados permitidos e reserva de orçamento (jardis_reservar_orcamento). Bloqueio → o modelo local SÓ
// se o proprietário autorizou a alternativa (`alternativaLocal`, desligada por padrão desde 2026-12-11);
// senão nenhum modelo responde e o código explica o motivo. Falha do local NUNCA vira chamada paga.
// O provedor nunca altera permissões, identidade nem memória: só gera o texto do turno.

export type IdProvedorIA =
  "ollama" | "openai" | "vercel" | "gemini" | "anthropic";

/**
 * Endereço de cada provedor com API compatível (Chat Completions e Responses). O Vercel AI Gateway é
 * UM provedor com muitos modelos ("criador/modelo"): o mesmo cliente atende OpenAI, Meta, Moonshot etc.
 */
export const URL_PROVEDOR = {
  openai: "https://api.openai.com",
  vercel: "https://ai-gateway.vercel.sh",
} as const;
export type ProvedorRemoto = keyof typeof URL_PROVEDOR;

/**
 * Roteamento no Vercel AI Gateway: só o provedor do PRÓPRIO criador do modelo ("openai/…" → openai),
 * sem `models` (a troca automática de modelo só acontece com essa lista, que o Jardis nunca envia).
 * Assim o preço registrado, a política de dados do criador e a ferramenta nativa continuam valendo.
 */
export function extrasGateway(modelo: string) {
  const criador = modelo.split("/")[0];
  return criador && modelo.includes("/")
    ? { providerOptions: { gateway: { only: [criador] } } }
    : {};
}

type ItemCatalogo = {
  id: IdProvedorIA;
  nome: string;
  local: boolean;
  /** Adaptador funcional no Jardis (testado com simuladores; nenhuma chamada real feita). */
  implementado: boolean;
  pendencia?: string;
};

export const CATALOGO_IA: readonly ItemCatalogo[] = [
  {
    id: "ollama",
    nome: "Ollama (local, via executor OpenJarvis)",
    local: true,
    implementado: true,
  },
  {
    id: "openai",
    nome: "OpenAI (API)",
    local: false,
    implementado: true,
  },
  {
    id: "vercel",
    nome: "Vercel AI Gateway (vários modelos)",
    local: false,
    implementado: true,
  },
  {
    id: "gemini",
    nome: "Google Gemini (API)",
    local: false,
    implementado: false,
    pendencia:
      "adaptador não implementado: contrato e configuração prontos; falta o adaptador e seus testes",
  },
  {
    id: "anthropic",
    nome: "Anthropic Claude (API)",
    local: false,
    implementado: false,
    pendencia:
      "adaptador não implementado: deve usar o SDK oficial (@anthropic-ai/sdk), dependência nova que exige coordenação com a outra equipe",
  },
];

export type EstadoProvedorIA =
  | "ativo"
  | "disponivel"
  | "configurado_desativado"
  | "nao_configurado"
  | "nao_implementado";

export type ResumoProvedorIA = {
  id: IdProvedorIA;
  nome: string;
  local: boolean;
  implementado: boolean;
  modelo: string | null;
  credencial: { mascara: string; atualizadoEm: Date } | null;
  autorizado: boolean;
  preco: ConfigIA["precos"][number] | null;
  padrao: boolean;
  estado: EstadoProvedorIA;
  motivo: string;
};

export function modeloLocal() {
  return process.env.JARDIS_MODELO_MOTOR ?? "qwen3.5:2b";
}

/**
 * Preço registrado e VÁLIDO (com fonte). Promoção/crédito vencido deixa de valer → sem preço → bloqueio.
 * Preço zero nunca libera chamada: a reserva exige valor positivo (o Jardis não confirma gratuidade).
 */
export function precoDe(
  cfg: ConfigIA,
  provedor: string,
  modelo: string,
  hoje = new Date().toISOString().slice(0, 10),
) {
  const p = cfg.precos.find(
    (x) => x.provedor === provedor && x.modelo === modelo,
  );
  if (!p) return null;
  if (p.validoAte && p.validoAte < hoje) return null;
  if (p.entradaPorMilhaoUSD <= 0 && p.saidaPorMilhaoUSD <= 0) return null;
  return p;
}

/** O que falta para um provedor externo poder responder (null = nada falta). */
function faltaParaExterno(
  item: ItemCatalogo,
  cfg: ConfigIA,
  temCredencial: boolean,
): string | null {
  if (!item.implementado) return item.pendencia ?? "adaptador não implementado";
  const id = item.id as Exclude<IdProvedorIA, "ollama">;
  if (!temCredencial) return "sem credencial própria do Jardis no cofre";
  const modelo = cfg.modelos[id];
  if (!modelo) return "modelo não configurado";
  if (!precoDe(cfg, id, modelo))
    return "preço do modelo sem fonte registrada, zerado ou vencido (sem preço válido não há estimativa nem reserva)";
  if (!cfg.autorizados[id]) return "não autorizado pelo proprietário";
  return null;
}

export async function resumoProvedoresIA(
  usuarioId: string,
  db?: BancoJardis,
): Promise<ResumoProvedorIA[]> {
  const [cfg, credenciais] = await Promise.all([
    lerConfiguracao(usuarioId, "ia", db),
    listarCredenciais(usuarioId, db).catch(() => []),
  ]);
  return CATALOGO_IA.map((item) => {
    const padrao = cfg.provedorPadrao === item.id;
    if (item.local)
      return {
        ...item,
        modelo: modeloLocal(),
        credencial: null,
        autorizado: true,
        preco: null,
        padrao,
        estado: padrao ? "ativo" : "disponivel",
        motivo: "local e gratuito (processamento no computador)",
      };
    const id = item.id as Exclude<IdProvedorIA, "ollama">;
    const cred = credenciais.find((c) => c.provedor === id) ?? null;
    const falta = faltaParaExterno(item, cfg, !!cred);
    const estado: EstadoProvedorIA = !item.implementado
      ? "nao_implementado"
      : falta
        ? cred || cfg.modelos[id]
          ? "configurado_desativado"
          : "nao_configurado"
        : padrao
          ? "ativo"
          : "disponivel";
    return {
      ...item,
      modelo: cfg.modelos[id] || null,
      credencial: cred
        ? { mascara: cred.mascara, atualizadoEm: cred.atualizadoEm }
        : null,
      autorizado: cfg.autorizados[id],
      preco: cfg.modelos[id] ? precoDe(cfg, id, cfg.modelos[id]) : null,
      padrao,
      estado,
      motivo: falta ?? "liberado para uso autorizado (sujeito ao orçamento)",
    };
  });
}

/** Estimativa CONSERVADORA (teto) do custo de um pedido, para a reserva. */
export function estimarCustoUSD(
  mensagens: MensagemMotor[],
  maxSaida: number,
  preco: { entradaPorMilhaoUSD: number; saidaPorMilhaoUSD: number },
) {
  // ~3 caracteres por token em português é um teto seguro (superestima).
  const entrada = Math.ceil(
    mensagens.reduce((s, m) => s + m.conteudo.length, 0) / 3,
  );
  return (
    (entrada * preco.entradaPorMilhaoUSD + maxSaida * preco.saidaPorMilhaoUSD) /
    1_000_000
  );
}

export type EscolhaMotor = {
  motor: MotorInteligencia;
  provedor: IdProvedorIA;
  mensagens: MensagemMotor[];
  /** Provedor configurado como padrão (pode diferir do usado se houve bloqueio). */
  solicitado: IdProvedorIA;
  /** Modelo configurado no provedor solicitado (para mostrar "solicitado × usado" quando há substituição). */
  modeloSolicitado: string;
  bloqueio: string | null;
  /**
   * Bloqueado e SEM alternativa autorizada: nenhum modelo é chamado; a resposta é do código
   * (textoSemAlternativa). `motor` fica como referência e não deve ser usado.
   */
  semAlternativa: boolean;
  reservaId: string | null;
  preco: ConfigIA["precos"][number] | null;
  usuarioId: string;
  contextoId: string | null;
  conversaId: string | null;
  agente: string | null;
};

type PedidoEscolha = {
  usuarioId: string;
  contextoId: string | null;
  conversaId?: string | null;
  agente?: string | null;
  mensagens: MensagemMotor[];
  maxSaida?: number;
  /**
   * Caracteres reservados para o que ainda vai entrar no pedido (resultados da pesquisa). A reserva é feita
   * UMA vez, antes da pesquisa, já com eles: sem orçamento para responder, nenhuma busca é gasta.
   */
  folgaCaracteres?: number;
  db?: BancoJardis;
  /** Simulador nos testes (nenhuma chamada real a provedor pago). */
  buscar?: typeof fetch;
};

const MAX_SAIDA_PADRAO = 1024;

export async function escolherMotorConversa(
  p: PedidoEscolha,
): Promise<EscolhaMotor> {
  const cfg = await lerConfiguracao(p.usuarioId, "ia", p.db);
  const base = {
    mensagens: p.mensagens,
    solicitado: cfg.provedorPadrao as IdProvedorIA,
    modeloSolicitado:
      cfg.provedorPadrao === "ollama"
        ? modeloLocal()
        : cfg.modelos[cfg.provedorPadrao] || cfg.provedorPadrao,
    reservaId: null,
    preco: null,
    usuarioId: p.usuarioId,
    contextoId: p.contextoId,
    conversaId: p.conversaId ?? null,
    agente: p.agente ?? null,
  };
  const local = (bloqueio: string | null): EscolhaMotor =>
    bloqueio && !cfg.alternativaLocal
      ? {
          ...base,
          motor: motorOpenJarvis,
          provedor: base.solicitado,
          bloqueio,
          semAlternativa: true,
        }
      : {
          ...base,
          motor: motorOpenJarvis,
          provedor: "ollama",
          bloqueio,
          semAlternativa: false,
        };
  if (cfg.provedorPadrao === "ollama") return local(null);

  const item = CATALOGO_IA.find((c) => c.id === cfg.provedorPadrao)!;
  const id = item.id as Exclude<IdProvedorIA, "ollama">;
  const chave = item.implementado
    ? await obterCredencial(p.usuarioId, id, p.db)
    : null;
  const falta = faltaParaExterno(item, cfg, !!chave);
  if (falta || !chave) return local(falta ?? "sem credencial");

  // O que é interno e não está autorizado é retirado em prepararEnvioExterno: não sai, logo não classifica.
  const dados = classificarDados(
    p.mensagens.filter(
      (m) => !m.interna || cfg.dadosPermitidos.includes("empresarial"),
    ),
  );
  if (dados === "sensivel" || !cfg.dadosPermitidos.includes(dados))
    return local(`dados "${dados}" não podem sair do servidor`);
  const envio = prepararEnvioExterno(p.mensagens, {
    dadosPermitidos: cfg.dadosPermitidos,
  });
  const modelo = cfg.modelos[id];
  const preco = precoDe(cfg, id, modelo)!;
  const maxSaida = p.maxSaida ?? MAX_SAIDA_PADRAO;
  const valor = estimarCustoUSD(
    p.folgaCaracteres
      ? [
          ...envio.mensagens,
          { papel: "sistema", conteudo: "x".repeat(p.folgaCaracteres) },
        ]
      : envio.mensagens,
    maxSaida,
    preco,
  );

  const r = await comEscopo(
    escopoPlataforma(p.usuarioId),
    (tx) =>
      tx.execute<{ id: string | null; motivo: string | null }>(sql`
        select * from jardis_reservar_orcamento(
          'ia', ${id}, ${modelo}, ${valor.toFixed(6)}::numeric,
          ${p.contextoId}::uuid, ${p.agente ?? null}, null::uuid, ${p.conversaId ?? null}::uuid)`),
    p.db,
  );
  const reserva = r.rows[0];
  if (!reserva?.id)
    return local(`orçamento: ${reserva?.motivo ?? "reserva recusada"}`);

  const url = URL_PROVEDOR[id as ProvedorRemoto];
  if (!url) return local("provedor sem endereço implementado");
  const motor = criarMotorCompativelOpenAI({
    id,
    nome: item.nome,
    provedor: id,
    modelo,
    local: false,
    pago: true,
    capacidades: ["conversar", "fluxo"],
    urlBase: () => url,
    // A credencial é decifrada só aqui, no servidor, e vai apenas no cabeçalho do pedido.
    cabecalhos: () => ({ Authorization: `Bearer ${chave}` }),
    caminhoSaude: "/v1/models",
    usoNoFluxo: true,
    ...(cfg.esforcoRaciocinio !== "padrao" && {
      extrasCorpo: { reasoning_effort: cfg.esforcoRaciocinio },
    }),
    buscar: p.buscar,
  });
  return {
    ...base,
    motor,
    provedor: id,
    mensagens: envio.mensagens,
    bloqueio: null,
    semAlternativa: false,
    reservaId: reserva.id,
    preco,
  };
}

/** Resposta do CÓDIGO quando o provedor selecionado está bloqueado e não há alternativa autorizada. */
export function textoSemAlternativa(e: EscolhaMotor) {
  const motivo = /dados "empresarial"/.test(e.bloqueio ?? "")
    ? "a mensagem usa informações das empresas guardadas no Jardis, e a configuração atual só permite enviar dados públicos e gerais a provedores externos"
    : /dados "(sensivel|pessoal)"/.test(e.bloqueio ?? "")
      ? "a mensagem contém dados pessoais ou sensíveis, que não saem do servidor"
      : `o provedor está bloqueado (${e.bloqueio})`;
  return `Não enviei esta mensagem ao ${e.modeloSolicitado} porque ${motivo}. Nenhum outro modelo foi usado no lugar, porque a substituição automática está desligada. Se quiser, autorize o modelo local como alternativa ou ajuste os dados permitidos em Configurações → Provedores e consumo.`;
}

/**
 * Telemetria e conciliação (PostgreSQL). Local: custo 0 e não cobrado; tokens só se o motor informou
 * (ausente = indisponível, nunca zero). Externo: a reserva vira sucesso/falha com o uso INFORMADO pelo
 * provedor; sem uso informado, o custo fica igual ao reservado (estimativa conservadora).
 */
export async function concluirUsoIA(
  e: EscolhaMotor,
  r: {
    ok: boolean;
    latenciaMs: number;
    uso?: UsoTokens;
    detalhe?: Record<string, unknown>;
  },
  db?: BancoJardis,
) {
  const tokens = {
    tokensEntrada: r.uso?.entrada ?? null,
    tokensSaida: r.uso?.saida ?? null,
    tokensCache: r.uso?.cache ?? null,
  };
  await comEscopo(
    escopoPlataforma(e.usuarioId),
    async (tx) => {
      if (e.reservaId && e.preco) {
        const custo = r.uso
          ? ((r.uso.entrada - (r.uso.cache ?? 0)) *
              e.preco.entradaPorMilhaoUSD +
              (r.uso.cache ?? 0) *
                (e.preco.cacheEntradaPorMilhaoUSD ??
                  e.preco.entradaPorMilhaoUSD) +
              r.uso.saida * e.preco.saidaPorMilhaoUSD) /
            1_000_000
          : null;
        await tx
          .update(consumoServicos)
          .set({
            estado: r.ok ? "sucesso" : "falha",
            latenciaMs: r.latenciaMs,
            ...tokens,
            ...(custo !== null
              ? { custoEstimado: custo.toFixed(6) }
              : r.ok
                ? { custoEstimado: sql`${consumoServicos.custoReservado}` }
                : {}),
            precoRef: {
              fonte: e.preco.fonte,
              versao: e.preco.versao,
              atualizadoEm: e.preco.atualizadoEm,
            },
            detalhe: {
              ...r.detalhe,
              usoInformado: !!r.uso,
            },
          })
          .where(eq(consumoServicos.id, e.reservaId));
        return;
      }
      await tx.insert(consumoServicos).values({
        tipo: "ia",
        provedor: e.provedor,
        modelo: e.motor.modelo,
        usuarioId: e.usuarioId,
        contextoId: e.contextoId,
        agente: e.agente,
        conversaId: e.conversaId,
        estado: r.ok ? "sucesso" : "falha",
        latenciaMs: r.latenciaMs,
        ...tokens,
        cobrada: false,
        custoEstimado: "0",
        moeda: "USD",
        detalhe: {
          ...r.detalhe,
          processamentoLocal: true,
          ...(e.bloqueio && {
            solicitado: e.solicitado,
            bloqueio: e.bloqueio,
          }),
        },
      });
    },
    db,
  );
}
