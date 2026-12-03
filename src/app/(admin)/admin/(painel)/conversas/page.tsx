import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { permissoesEfetivas } from "@/features/autenticacao/lib/permissoes";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";
import { SLUG_GERAL } from "@/features/contextos/lib/exigir-escopo-conversa";
import { PainelConversas } from "@/features/conversas/components/painel-conversas";
import { obterPreferenciaFimDaFala } from "@/features/preferencias/queries/obter-fim-da-fala";

export const metadata: Metadata = { title: "Conversas" };

// Rota /admin/conversas: conversa real com o Jardis (texto e voz).
// Só os contextos em que o usuário pode conversar chegam ao navegador.
export default async function PaginaConversas() {
  const acesso = await obterAcesso();
  if (!acesso.permitido) redirect("/admin/entrar");
  const contextos = acesso.contextos
    .filter((c) =>
      permissoesEfetivas(acesso.papel, c.papel).has("conversas:usar"),
    )
    .map(({ slug, nome, tipo, ficticio }) => ({ slug, nome, tipo, ficticio }));
  // Conversa Geral (Etapa 11): só com autorização transversal explícita (validada também no servidor e no RLS).
  const opcoes = [
    ...(acesso.acessoTransversal && contextos.length
      ? [
          {
            slug: SLUG_GERAL,
            nome: "Geral · todas as empresas",
            tipo: "geral" as const,
            ficticio: false,
          },
        ]
      : []),
    ...contextos,
  ];
  const preferencia = await obterPreferenciaFimDaFala(acesso.usuario.id);

  return (
    <div className="flex h-dvh flex-col">
      {contextos.length ? (
        <PainelConversas
          contextos={opcoes}
          preferenciaFimDaFala={preferencia}
        />
      ) : (
        <p className="text-muted-foreground p-8 text-sm">
          Você não tem vínculo com nenhum contexto autorizado.
        </p>
      )}
    </div>
  );
}
