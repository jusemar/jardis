import "server-only";

import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

import { z } from "zod";

// Ferramentas dos agentes: reaproveitam as do OpenJarvis instalado (sem modificá-lo) por uma ponte em
// Python executada com o ambiente dele (`scripts/ferramentas/openjarvis_ferramentas.py`):
//   busca_web       → WebSearchTool (DuckDuckGo via `ddgs`, gratuito, sem chave) + EgressGuard nos termos;
//   leitura_pagina  → WebSearchTool._fetch_url (SSRF a cada redirecionamento) + robots.txt;
//   ambas           → InjectionScanner no conteúdo recebido.
// Uma ferramenta por vez, com tempo máximo; conteúdo externo volta como DADO não confiável.

export type ResultadoBusca = {
  titulo: string;
  url: string;
  resumo: string;
  /** Empresa do bloco de resultados locais do buscador (mesma resposta; indício, não fato). */
  local?: {
    nome: string;
    categoria: string | null;
    endereco: string | null;
    telefone: string | null;
    site: string | null;
  };
};

export type RespostaBusca =
  | {
      ok: true;
      motor: string;
      resultados: ResultadoBusca[];
      injecao: string[];
      ms: number;
      /** Central de pesquisa: provedores/mecanismos tentados e se veio do cache. */
      tentativas?: unknown[];
      cache?: boolean;
    }
  | {
      ok: false;
      erro: string;
      detalhe?: string;
      categorias?: string[];
      ms?: number;
      tentativas?: unknown[];
    };

export type RespostaPagina =
  | {
      ok: true;
      texto: string;
      robots: boolean | null;
      injecao: string[];
      ms: number;
    }
  | { ok: false; erro: string; detalhe?: string; ms?: number };

/**
 * Pesquisa de empresas por mapa (Google Maps pela central, mesma franquia). Ferramentas sem esse
 * mecanismo fazem a pesquisa normal; o mecanismo EFETIVO vem sempre em `motor`.
 */
export type OpcoesBusca = { mecanismo?: "google_maps" };

/** Interface das ferramentas (os testes podem injetar simuladores, sempre rotulados como tal). */
export interface FerramentasAgente {
  /** Identifica a origem real das ferramentas (para registro honesto). */
  readonly origem: string;
  busca(
    consulta: string,
    maximo: number,
    sinal?: AbortSignal,
    opcoes?: OpcoesBusca,
  ): Promise<RespostaBusca>;
  pagina(url: string, sinal?: AbortSignal): Promise<RespostaPagina>;
  /**
   * Ferramentas identificadas para UMA tarefa (quem pediu, empresa, agente): a central de pesquisa usa
   * isso para permissões, franquia, cache e telemetria. Simuladores de teste não precisam implementar.
   */
  paraTarefa?(info: InfoTarefaFerramentas): FerramentasAgente;
}

export type InfoTarefaFerramentas = {
  tarefaId: string;
  usuarioId: string;
  contextoId: string;
  agente: string;
  conversaId?: string | null;
};

const esquemaBusca = z.union([
  z.object({
    ok: z.literal(true),
    motor: z.string(),
    resultados: z
      .array(
        z.object({
          titulo: z.string(),
          url: z.string().url(),
          resumo: z.string(),
        }),
      )
      .max(20),
    injecao: z.array(z.string()),
    ms: z.number(),
  }),
  z.object({
    ok: z.literal(false),
    erro: z.string(),
    detalhe: z.string().optional(),
    categorias: z.array(z.string()).optional(),
    ms: z.number().optional(),
  }),
]);
const esquemaPagina = z.union([
  z.object({
    ok: z.literal(true),
    texto: z.string().max(20_000),
    robots: z.boolean().nullable(),
    injecao: z.array(z.string()),
    ms: z.number(),
  }),
  z.object({
    ok: z.literal(false),
    erro: z.string(),
    detalhe: z.string().optional(),
    ms: z.number().optional(),
  }),
]);

const PYTHON =
  process.env.JARDIS_OPENJARVIS_PYTHON ??
  path.join(os.homedir(), "jardes-stack/OpenJarvis/.venv/bin/python");
const HOME_EXECUTOR =
  process.env.JARDIS_EXECUTOR_HOME ??
  path.join(os.homedir(), "jardes-stack/jardis-executor/home");
const PONTE = path.join(
  process.cwd(),
  "scripts/ferramentas/openjarvis_ferramentas.py",
);
const LIMITE_MS = 45_000;

function rodarPonte(pedido: object, sinal?: AbortSignal): Promise<unknown> {
  return new Promise((resolver) => {
    const filho = spawn(PYTHON, [PONTE], {
      // Ambiente mínimo: nenhuma variável do Jardis (credenciais, banco) chega ao processo da ferramenta.
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: os.homedir(),
        OPENJARVIS_HOME: HOME_EXECUTOR,
        HF_HUB_OFFLINE: "1",
        OPENJARVIS_WEB_SEARCH_ENGINE: "duckduckgo",
      } as unknown as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let saida = "";
    const encerrar = (r: unknown) => {
      clearTimeout(relogio);
      sinal?.removeEventListener("abort", aoCancelar);
      resolver(r);
    };
    const aoCancelar = () => {
      filho.kill("SIGKILL");
      encerrar({ ok: false, erro: "cancelada" });
    };
    const relogio = setTimeout(() => {
      filho.kill("SIGKILL");
      encerrar({
        ok: false,
        erro: "tempo_esgotado",
        detalhe: `mais de ${LIMITE_MS / 1000} s`,
      });
    }, LIMITE_MS);
    sinal?.addEventListener("abort", aoCancelar, { once: true });
    filho.stdout.on("data", (d: Buffer) => {
      if (saida.length < 200_000) saida += d.toString("utf8");
    });
    filho.on("error", (e) =>
      encerrar({ ok: false, erro: "indisponivel", detalhe: e.message }),
    );
    filho.on("close", () => {
      try {
        encerrar(JSON.parse(saida));
      } catch {
        encerrar({ ok: false, erro: "resposta_invalida" });
      }
    });
    filho.stdin.end(JSON.stringify(pedido));
  });
}

const esquemaVerificacao = z.object({
  ok: z.literal(true),
  permitido: z.boolean(),
  categorias: z.array(z.string()),
  injecao: z.array(z.string()),
});

/**
 * Proteções do OpenJarvis para provedores da central de pesquisa que chamam o serviço no servidor web
 * (ex.: SerpApi): EgressGuard na consulta ANTES do envio e InjectionScanner nos textos recebidos.
 * Falha da verificação → a consulta não sai (nunca "passa sem verificar").
 */
export async function verificarConsultaETextos(
  consulta: string,
  textos: string[],
  sinal?: AbortSignal,
): Promise<z.infer<typeof esquemaVerificacao> | null> {
  const r = esquemaVerificacao.safeParse(
    await rodarPonte({ ferramenta: "verificar", consulta, textos }, sinal),
  );
  return r.success ? r.data : null;
}

export const ferramentasOpenJarvis: FerramentasAgente = {
  origem: "openjarvis:web_search(duckduckgo)+fetch_url",
  async busca(consulta, maximo, sinal) {
    const r = esquemaBusca.safeParse(
      await rodarPonte({ ferramenta: "busca", consulta, maximo }, sinal),
    );
    return r.success ? r.data : { ok: false, erro: "resposta_invalida" };
  },
  async pagina(url, sinal) {
    const r = esquemaPagina.safeParse(
      await rodarPonte({ ferramenta: "pagina", url }, sinal),
    );
    return r.success ? r.data : { ok: false, erro: "resposta_invalida" };
  },
};
