import { LockKeyhole } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { MARCA } from "@/constants/marca";

export const metadata: Metadata = { title: "Entrar" };

// Rota pública /admin/entrar. Não há formulário de login porque o Better Auth
// ainda não está configurado: exibir um formulário seria simular algo inexistente.
export default function PaginaEntrar() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <LockKeyhole className="text-primary size-6" aria-hidden="true" />
          <CardTitle className="mt-2 text-xl">
            Painel administrativo do {MARCA}
          </CardTitle>
          <CardDescription>Acesso restrito.</CardDescription>
        </CardHeader>
        <CardContent className="text-muted-foreground space-y-4 text-sm">
          <p>
            A autenticação (Better Auth) ainda não foi configurada. Por
            segurança, o painel permanece bloqueado até a etapa de integração.
          </p>
          <Button variant="outline" asChild>
            <Link href="/">Voltar à página inicial</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
