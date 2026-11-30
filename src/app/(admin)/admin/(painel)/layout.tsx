import { redirect } from "next/navigation";

import { BarraLateral } from "@/features/administracao/components/barra-lateral";
import { registrarAuditoria } from "@/features/auditoria/lib/registrar-auditoria";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";
import { ProvedorReactQuery } from "@/providers/react-query";

// A verificação de acesso precisa rodar em TODA requisição: nada aqui é pré-renderizado.
export const dynamic = "force-dynamic";

// Layout PROTEGIDO do painel: sessão do Better Auth validada no servidor
// + perfil ativo na plataforma. Sem isso → /admin/entrar.
export default async function LayoutPainel({
  children,
}: {
  children: React.ReactNode;
}) {
  const acesso = await obterAcesso();
  if (!acesso.permitido) {
    if (acesso.motivo === "sem_permissao") {
      await registrarAuditoria({
        usuarioId: null,
        contextoId: null,
        acao: "painel.acesso_negado",
        resultado: "negado",
      });
    }
    redirect(`/admin/entrar?motivo=${acesso.motivo}`);
  }

  return (
    <ProvedorReactQuery>
      <div className="flex min-h-dvh">
        <BarraLateral
          usuario={{ nome: acesso.usuario.nome, papel: acesso.papel }}
          totalContextos={acesso.contextos.length}
        />
        <main className="flex min-w-0 flex-1 flex-col">{children}</main>
      </div>
    </ProvedorReactQuery>
  );
}
