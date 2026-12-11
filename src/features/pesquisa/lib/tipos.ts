// Contrato da CENTRAL DE PESQUISA do Jardis: independente do modelo de IA (Qwen, OpenAI, Gemini, Claude
// e os agentes usam as mesmas ferramentas). Novos provedores implementam `ProvedorPesquisa`.

export type MecanismoPesquisa =
  "google" | "google_maps" | "bing" | "duckduckgo";

/** Nome exibido do mecanismo (painel de consumo e evidências das tarefas). */
export const ROTULO_MECANISMO: Record<MecanismoPesquisa, string> = {
  google: "Google",
  google_maps: "Google Maps",
  bing: "Bing",
  duckduckgo: "DuckDuckGo",
};
export type IdProvedorPesquisa = "serpapi" | "duckduckgo";

/** Resultado NORMALIZADO. A descrição vem do buscador: é indício, não fato comprovado. */
export type ResultadoPesquisa = {
  posicao: number;
  titulo: string;
  url: string;
  descricao: string;
  /** Data informada pelo buscador (quando houver); null = não informada. */
  data: string | null;
  dominio: string;
  provedor: IdProvedorPesquisa;
  mecanismo: MecanismoPesquisa;
  /**
   * Empresa do bloco de resultados LOCAIS do Google (`local_results`), que vem na MESMA resposta da
   * pesquisa orgânica (sem consumo adicional). Dados informados pelo buscador: indício, não fato.
   */
  local?: {
    nome: string;
    categoria: string | null;
    endereco: string | null;
    telefone: string | null;
    site: string | null;
  };
};

export type ErroPesquisa =
  | "nao_configurado"
  | "credencial_invalida"
  | "franquia_esgotada"
  | "limite_por_hora"
  | "limite_autorizado"
  | "saldo_nao_confirmado"
  | "plano_pago_sem_autorizacao"
  | "desativado"
  | "indisponivel"
  | "tempo_esgotado"
  | "resposta_invalida"
  | "bloqueio_do_buscador"
  | "egress"
  | "cancelada";

export type RespostaProvedor =
  | {
      ok: true;
      resultados: ResultadoPesquisa[];
      /** Identificador do provedor para a busca (auditoria), quando houver. */
      idExterno?: string;
      /** Padrões de injeção encontrados nos textos recebidos (tratados só como dado). */
      injecao: string[];
      ms: number;
    }
  | {
      ok: false;
      erro: ErroPesquisa;
      detalhe?: string;
      http?: number;
      ms: number;
    };

export type PedidoPesquisa = {
  consulta: string;
  maximo: number;
  /** Local (cidade/estado) quando pertinente; o país é sempre o Brasil. */
  local?: string | null;
  mecanismo: Exclude<MecanismoPesquisa, "duckduckgo">;
  /** Google Maps: deslocamento da paginação (0, 20, 40…). Cada página é UMA pesquisa da franquia. */
  inicio?: number;
  sinal?: AbortSignal;
};

export interface ProvedorPesquisa {
  id: IdProvedorPesquisa;
  pesquisar(p: PedidoPesquisa): Promise<RespostaProvedor>;
}

/** Cada provedor/mecanismo tentado numa pesquisa (registro honesto do que aconteceu). */
export type Tentativa = {
  provedor: IdProvedorPesquisa;
  mecanismo: MecanismoPesquisa | null;
  ok: boolean;
  erro?: ErroPesquisa;
  detalhe?: string;
  ms?: number;
  /** Veio do cache do Jardis (sem nova consulta externa). */
  cache?: boolean;
};

export type RespostaCentral =
  | {
      ok: true;
      resultados: ResultadoPesquisa[];
      provedor: IdProvedorPesquisa;
      mecanismo: MecanismoPesquisa;
      cache: boolean;
      tentativas: Tentativa[];
      injecao: string[];
      ms: number;
    }
  | { ok: false; erro: string; tentativas: Tentativa[]; ms: number };

export function dominioDe(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
