import {
  LIMITES_PERSONALIZADO,
  type ModoFimDaFala,
  SILENCIO_POR_MODO,
} from "../constants/fim-da-fala";

export type PreferenciaFimDaFala = {
  modo: ModoFimDaFala;
  silencioPersonalizadoMs: number | null;
};

/** Silêncio (ms) que encerra a fala; `null` = modo manual (o usuário encerra). Regra pura. */
export function silencioDaPreferencia(p: PreferenciaFimDaFala): number | null {
  if (p.modo === "manual") return null;
  if (p.modo === "personalizado") {
    const v = p.silencioPersonalizadoMs ?? LIMITES_PERSONALIZADO.padraoMs;
    return Math.min(
      LIMITES_PERSONALIZADO.maximoMs,
      Math.max(LIMITES_PERSONALIZADO.minimoMs, v),
    );
  }
  return SILENCIO_POR_MODO[p.modo];
}

/** Texto curto para a interface ("2 s", "0,8 s"). */
export function formatarSegundos(ms: number) {
  return `${(ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s`;
}
