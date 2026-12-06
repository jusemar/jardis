import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";
import { SLUG_GERAL } from "@/features/contextos/lib/exigir-escopo-conversa";
import { HomePublica } from "@/features/home/components/home-publica";
import type { SessaoHome } from "@/features/home/contratos";
import { silencioDaPreferencia } from "@/features/preferencias/lib/fim-da-fala";
import { obterPreferenciaFimDaFala } from "@/features/preferencias/queries/obter-fim-da-fala";

export const dynamic = "force-dynamic";

export default async function PaginaInicial() {
  let sessao: SessaoHome | null = null;
  let motivo: "sessao_ausente" | "sem_permissao" | "indisponivel" | null = null;
  try {
    const acesso = await obterAcesso();
    if (acesso.permitido) {
      const contextos = acesso.contextos
        .filter((c) =>
          permissoesEfetivas(acesso.papel, c.papel).has("conversas:usar"),
        )
        .map(({ slug, nome }) => ({ slug, nome }));
      if (contextos.length && acesso.acessoTransversal)
        contextos.unshift({ slug: SLUG_GERAL, nome: "Geral" });
      sessao = {
        id: acesso.usuario.id,
        nome: acesso.usuario.nome,
        painel: permissoesEfetivas(acesso.papel, null).has("painel:acessar"),
        contextos,
        silencioMs: silencioDaPreferencia(
          await obterPreferenciaFimDaFala(acesso.usuario.id),
        ),
      };
    } else motivo = acesso.motivo;
  } catch {
    motivo = "indisponivel";
  }
  return <HomePublica sessao={sessao} motivo={motivo} />;
}
