import "server-only";

// Laço do conhecimento no processo do servidor Next.js: a cada ciclo, incorpora as edições do
// proprietário no Obsidian e projeta as alterações pendentes. Sem fila distribuída (ARQUITETURA §1:
// simples primeiro). Desligue com JARDIS_OBSIDIAN=desligado.
import { projetarPendentes } from "./projetar";
import { sincronizarVault } from "./sincronizar";
import { caminhoVault, comTravaDoVault } from "./vault";

const INTERVALO_MS = 15_000;
const estado = globalThis as unknown as {
  __jardisLacoConhecimento?: NodeJS.Timeout;
  __jardisUltimoErro?: string;
};

/** Um ciclo completo (sincronizar → projetar). Exportado para o script de linha de comando e testes. */
export async function cicloConhecimento(vault = caminhoVault()) {
  if (!vault) return null;
  return comTravaDoVault(async () => {
    const sincronizacao = await sincronizarVault(vault);
    const projecao = await projetarPendentes(vault);
    return { sincronizacao, projecao };
  });
}

/** Projeta logo após um aprendizado (sem atrasar a resposta ao usuário). */
export function agendarProjecao() {
  const vault = caminhoVault();
  if (!vault) return;
  setTimeout(() => {
    void comTravaDoVault(() => projetarPendentes(vault)).catch((e) =>
      registrarErro(e),
    );
  }, 0);
}

function registrarErro(e: unknown) {
  const msg = (e as Error)?.message ?? String(e);
  if (estado.__jardisUltimoErro !== msg)
    console.error("[conhecimento] ciclo do Obsidian:", msg);
  estado.__jardisUltimoErro = msg;
}

export function iniciarLacoConhecimento() {
  if (estado.__jardisLacoConhecimento || !caminhoVault()) return;
  const tique = () =>
    cicloConhecimento()
      .then(() => (estado.__jardisUltimoErro = undefined))
      .catch(registrarErro);
  setTimeout(tique, 5_000);
  estado.__jardisLacoConhecimento = setInterval(tique, INTERVALO_MS);
}
