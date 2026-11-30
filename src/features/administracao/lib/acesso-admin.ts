import "server-only";

import { lerAmbiente } from "@/lib/ambiente";

import { previewLocalPermitido } from "./preview-local";

export type MotivoBloqueio = "autenticacao_pendente";

export type AcessoAdmin =
  | { permitido: true; modo: "preview-local" }
  | { permitido: false; motivo: MotivoBloqueio };

/**
 * Decide, NO SERVIDOR, se a requisição pode ver o painel administrativo.
 *
 * Política "fail-closed": enquanto o Better Auth não estiver configurado
 * (banco, sessões e papéis), nenhuma sessão pode ser validada e o acesso é
 * negado, mesmo que exista um cookie com o nome da sessão.
 *
 * Etapa futura: trocar o bloqueio por `auth.api.getSession()` + verificação
 * de papel (administrador geral / administrador do tenant).
 */
export function avaliarAcessoAdmin(host: string | null): AcessoAdmin {
  const ambiente = lerAmbiente();
  if (
    previewLocalPermitido({
      nodeEnv: ambiente.NODE_ENV,
      flag: ambiente.JARDIS_ADMIN_PREVIEW_LOCAL,
      host,
    })
  ) {
    return { permitido: true, modo: "preview-local" };
  }
  return { permitido: false, motivo: "autenticacao_pendente" };
}
