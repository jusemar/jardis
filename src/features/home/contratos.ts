import {
  type EstadoInteracao,
  ROTULOS_ESTADO,
} from "@/features/conversas/types/interacao";

export type EstadoHome =
  EstadoInteracao | "executando" | "autorizacao" | "indisponivel";
export const rotulos: Record<EstadoHome, string> = {
  ...ROTULOS_ESTADO,
  executando: "Executando tarefa",
  autorizacao: "Aguardando autorização",
  indisponivel: "Indisponível",
};

export type SinalVisual = {
  estado: EstadoHome;
  nivel: number;
  nivelSaida?: () => number;
};
export type PainelHome = "historico" | "fornecedores" | "transcricao";
export type SessaoHome = {
  id: string;
  nome: string;
  painel: boolean;
  contextos: { slug: string; nome: string }[];
  silencioMs: number | null;
};

/** Somente pedidos expressos da pessoa passam por aqui. A saída do modelo é texto. */
export function comandoDaHome(texto: string): PainelHome | "admin" | null {
  const pedido = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/^jardis[,!:\s]+/, "")
    .replace(/^por favor[,\s]+/, "")
    .replace(/[.!?]+$/, "")
    .trim();
  if (
    /^(?:abra|abrir|acesse|acessar|mostre) (?:o )?(?:admin|painel administrativo)$/.test(
      pedido,
    )
  )
    return "admin";
  if (
    /^(?:mostre|mostrar|liste|listar|abra|abrir|quais sao) (?:(?:os|meus|os meus) )?fornecedores$/.test(
      pedido,
    )
  )
    return "fornecedores";
  if (
    /^(?:abra|mostre|abrir) (?:(?:o|meu) )?historico(?: de conversas)?$/.test(
      pedido,
    )
  )
    return "historico";
  if (/^(?:abra|mostre|abrir) (?:a )?transcricao$/.test(pedido))
    return "transcricao";
  return null;
}
