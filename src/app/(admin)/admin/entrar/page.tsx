import { LockKeyhole } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { MARCA } from "@/constants/marca";
import { FormularioEntrar } from "@/features/autenticacao/components/formulario-entrar";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";

export const metadata: Metadata = { title: "Entrar" };
export const dynamic = "force-dynamic";

const MENSAGENS: Record<string, string> = {
  sessao_ausente: "Entre para acessar o painel.",
  sem_permissao: "Sua conta não tem acesso ao painel administrativo.",
};

// Rota pública /admin/entrar (Better Auth, e-mail e senha). Não há cadastro público.
export default async function PaginaEntrar({
  searchParams,
}: {
  searchParams: Promise<{ motivo?: string }>;
}) {
  const acesso = await obterAcesso();
  if (acesso.permitido) redirect("/admin");
  const { motivo } = await searchParams;

  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <LockKeyhole className="text-primary size-6" aria-hidden="true" />
          <CardTitle className="mt-2 text-xl">
            Painel administrativo do {MARCA}
          </CardTitle>
          <CardDescription>
            {(motivo && MENSAGENS[motivo]) ?? "Acesso restrito."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormularioEntrar />
          <p className="text-muted-foreground text-xs">
            Não há cadastro público. A conta do proprietário é criada com{" "}
            <code>npm run proprietario:configurar</code>.{" "}
            <Link href="/" className="underline">
              Página inicial
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
