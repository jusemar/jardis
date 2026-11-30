import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { AvisoPreviewLocal } from "@/features/administracao/components/aviso-preview-local";
import { BarraLateral } from "@/features/administracao/components/barra-lateral";
import { avaliarAcessoAdmin } from "@/features/administracao/lib/acesso-admin";

// A verificação de acesso precisa rodar em TODA requisição: nada aqui é pré-renderizado.
export const dynamic = "force-dynamic";

// Layout PROTEGIDO do painel: toda tela abaixo dele passa pela verificação
// de acesso no servidor. Sem acesso → /admin/entrar.
export default async function LayoutPainel({
  children,
}: {
  children: React.ReactNode;
}) {
  const acesso = avaliarAcessoAdmin((await headers()).get("host"));
  if (!acesso.permitido) redirect(`/admin/entrar?motivo=${acesso.motivo}`);

  return (
    <div className="flex min-h-dvh">
      <BarraLateral />
      <main className="flex min-w-0 flex-1 flex-col">
        {acesso.modo === "preview-local" && <AvisoPreviewLocal />}
        {children}
      </main>
    </div>
  );
}
