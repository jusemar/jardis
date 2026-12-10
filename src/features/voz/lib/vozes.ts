import "server-only";

import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { VOZ_PADRAO } from "@/features/plataforma/constants/configuracoes";
import { lerConfiguracao } from "@/features/plataforma/lib/configuracoes-servidor";

import { vozDoArquivo, type VozLocal } from "./vozes-texto";

// Vozes REALMENTE instaladas no Kokoro local (lidas do disco; nada é inventado nem baixado).
function pastaDasVozes(): string | null {
  if (process.env.JARDIS_VOZES_KOKORO_DIR)
    return process.env.JARDIS_VOZES_KOKORO_DIR;
  const base = join(
    homedir(),
    "jardes-stack/voice-models/hf/hub/models--hexgrad--Kokoro-82M/snapshots",
  );
  try {
    const snap = readdirSync(base).sort().at(-1);
    return snap ? join(base, snap, "voices") : null;
  } catch {
    return null;
  }
}

export function listarVozesLocais(): VozLocal[] {
  const pasta = pastaDasVozes();
  if (!pasta) return [];
  try {
    return readdirSync(pasta)
      .map(vozDoArquivo)
      .filter((v): v is VozLocal => !!v)
      .sort(
        (a, b) => a.genero.localeCompare(b.genero) || a.id.localeCompare(b.id),
      );
  } catch {
    return [];
  }
}

/** Voz escolhida (configuração do núcleo); se não estiver instalada, a padrão aprovada (pf_dora). */
export async function vozConfigurada(usuarioId: string) {
  const cfg = await lerConfiguracao(usuarioId, "voz").catch(() => VOZ_PADRAO);
  const existe = listarVozesLocais().some((v) => v.id === cfg.vozId);
  return existe ? cfg : { ...VOZ_PADRAO, velocidade: cfg.velocidade };
}
