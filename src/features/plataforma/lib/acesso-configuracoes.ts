import "server-only";

import { PERMISSOES_PLATAFORMA } from "@/features/autenticacao/constants/permissoes";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";

/**
 * Configurações da plataforma (provedores, credenciais, orçamento, voz): só quem tem
 * `motores:configurar` (hoje, só o proprietário). Conferido no servidor; o RLS confere de novo.
 */
export async function exigirConfigurador() {
  const acesso = await obterAcesso();
  if (!acesso.permitido) return null;
  if (!PERMISSOES_PLATAFORMA[acesso.papel].includes("motores:configurar"))
    return null;
  return acesso;
}
