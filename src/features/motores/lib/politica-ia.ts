// Política da arquitetura HÍBRIDA de IA (decisão aprovada pelo proprietário, Etapa 11):
// local (Ollama, gratuito) por padrão; OpenAI via API só com autorização, credencial própria do
// Jardis no servidor, dados permitidos e dentro dos limites de consumo. Pura (sem rede): testável.
//
// Regra de ouro: falha ou ausência do modelo local NUNCA vira chamada paga automática.
import type { CodigoErroMotor } from "../types/motor";

export type ModoIA = "local" | "openai" | "automatico";

/** Classe dos dados que iriam ao provedor (da menos para a mais protegida). */
export type ClasseDados =
  "publico" | "geral" | "empresarial" | "pessoal" | "sensivel";

export type TipoTarefa =
  "conversa" | "extracao" | "intencao" | "planejamento" | "ferramentas";

export type TarefaIA = {
  tipo: TipoTarefa;
  complexidade: "baixa" | "media" | "alta";
  dados: ClasseDados;
  /** Rastreabilidade de custo. */
  contextoId?: string;
  agente?: string;
};

export type ConfigIA = {
  modo: ModoIA;
  externo: {
    /** Autorização explícita do proprietário para usar o provedor pago. */
    autorizado: boolean;
    credencialPresente: boolean;
    modeloConfigurado: boolean;
    /** Classes de dados que podem sair do servidor (padrão: só público/geral). */
    dadosPermitidos: ClasseDados[];
    limiteDiarioUSD: number;
    limiteMensalUSD: number;
    /** Só com autorização própria: usar o externo quando o local estiver fora do ar. */
    substituirLocalIndisponivel: boolean;
  };
};

export type EstadoIA = {
  localDisponivel: boolean;
  gastoHojeUSD: number;
  gastoMesUSD: number;
};

export type DecisaoIA =
  | { motor: "local"; motivo: string }
  | { motor: "externo"; motivo: string }
  | {
      motor: null;
      motivo: string;
      bloqueio: CodigoErroMotor | "local_indisponivel";
    };

const CLASSES: ClasseDados[] = [
  "publico",
  "geral",
  "empresarial",
  "pessoal",
  "sensivel",
];

/** Lê a política do ambiente do SERVIDOR. Sem nada configurado: modo local, externo bloqueado. */
export function lerConfigIA(
  env: Record<string, string | undefined> = process.env,
): ConfigIA {
  const modo = (["local", "openai", "automatico"] as const).find(
    (m) => m === env.JARDIS_IA_MODO,
  );
  const dados = (env.JARDIS_IA_DADOS_EXTERNOS ?? "publico,geral")
    .split(",")
    .map((d) => d.trim())
    .filter((d): d is ClasseDados => CLASSES.includes(d as ClasseDados))
    // "sensivel" nunca sai, nem se configurado.
    .filter((d) => d !== "sensivel");
  const numero = (v?: string) => Math.max(0, Number(v ?? 0) || 0);
  return {
    modo: modo ?? "local",
    externo: {
      autorizado: env.JARDIS_IA_EXTERNO_AUTORIZADO === "sim",
      // Credencial PRÓPRIA do Jardis (nunca copiada de outro projeto); só a presença é lida aqui.
      credencialPresente: !!env.JARDIS_OPENAI_API_KEY,
      modeloConfigurado: !!env.JARDIS_OPENAI_MODELO,
      dadosPermitidos: dados,
      limiteDiarioUSD: numero(env.JARDIS_IA_LIMITE_DIARIO_USD),
      limiteMensalUSD: numero(env.JARDIS_IA_LIMITE_MENSAL_USD),
      substituirLocalIndisponivel:
        env.JARDIS_IA_EXTERNO_SUBSTITUI_LOCAL === "sim",
    },
  };
}

/** Por que o provedor externo NÃO pode ser usado agora (null = pode). */
export function bloqueioExterno(
  tarefa: Pick<TarefaIA, "dados">,
  config: ConfigIA,
  estado: Pick<EstadoIA, "gastoHojeUSD" | "gastoMesUSD">,
): { codigo: CodigoErroMotor; motivo: string } | null {
  const e = config.externo;
  if (!e.autorizado)
    return {
      codigo: "nao_autorizado",
      motivo: "provedor externo não autorizado",
    };
  if (!e.credencialPresente || !e.modeloConfigurado)
    return { codigo: "sem_credencial", motivo: "credencial ou modelo ausente" };
  if (!e.dadosPermitidos.includes(tarefa.dados))
    return {
      codigo: "nao_autorizado",
      motivo: `dados "${tarefa.dados}" não podem sair do servidor`,
    };
  // Limite 0 = nenhum gasto autorizado.
  if (estado.gastoHojeUSD >= e.limiteDiarioUSD)
    return { codigo: "limite_atingido", motivo: "limite diário atingido" };
  if (estado.gastoMesUSD >= e.limiteMensalUSD)
    return { codigo: "limite_atingido", motivo: "limite mensal atingido" };
  return null;
}

/** Escolhe o motor de UMA tarefa conforme modo, complexidade, dados, disponibilidade e limites. */
export function decidirMotor(
  tarefa: TarefaIA,
  config: ConfigIA,
  estado: EstadoIA,
): DecisaoIA {
  const bloqueio = bloqueioExterno(tarefa, config, estado);
  const local = (motivo: string): DecisaoIA =>
    estado.localDisponivel
      ? { motor: "local", motivo }
      : {
          motor: null,
          motivo: `${motivo}; modelo local indisponível`,
          bloqueio: "local_indisponivel",
        };

  if (config.modo === "local") return local("modo local");

  if (config.modo === "openai") {
    if (!bloqueio) return { motor: "externo", motivo: "modo OpenAI" };
    // Cai para o local (gratuito), nunca o contrário.
    return local(`modo OpenAI bloqueado (${bloqueio.motivo})`);
  }

  // Automático: tarefas exigentes vão ao externo quando permitido; o resto fica no local.
  const exigente =
    tarefa.complexidade === "alta" ||
    tarefa.tipo === "planejamento" ||
    tarefa.tipo === "ferramentas";
  if (exigente && !bloqueio)
    return { motor: "externo", motivo: "tarefa complexa e externo autorizado" };
  if (estado.localDisponivel)
    return {
      motor: "local",
      motivo: bloqueio ? `local (${bloqueio.motivo})` : "local é suficiente",
    };
  if (!bloqueio && config.externo.substituirLocalIndisponivel)
    return {
      motor: "externo",
      motivo: "local indisponível e substituição autorizada",
    };
  return {
    motor: null,
    motivo: "modelo local indisponível; nenhuma chamada paga automática",
    bloqueio: "local_indisponivel",
  };
}
