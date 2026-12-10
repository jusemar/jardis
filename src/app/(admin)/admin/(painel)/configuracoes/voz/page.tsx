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
import { ConfigVozForm } from "@/features/plataforma/components/config-voz";
import { exigirConfigurador } from "@/features/plataforma/lib/acesso-configuracoes";
import { lerConfiguracao } from "@/features/plataforma/lib/configuracoes-servidor";
import { listarVozesLocais } from "@/features/voz/lib/vozes";

export const metadata: Metadata = { title: "Voz" };
export const dynamic = "force-dynamic";

export default async function PaginaVoz() {
  const acesso = await exigirConfigurador();
  if (!acesso) redirect("/admin");
  const [valor, vozes] = await Promise.all([
    lerConfiguracao(acesso.usuario.id, "voz"),
    Promise.resolve(listarVozesLocais()),
  ]);
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-1">
        <p className="text-muted-foreground text-xs">
          <Link href="/admin/configuracoes" className="underline">
            Configurações
          </Link>{" "}
          → Voz
        </p>
        <h1 className="text-2xl font-semibold">Voz</h1>
        <p className="text-muted-foreground text-sm">
          Síntese local (Kokoro) e transcrição local (Faster-Whisper). Nenhum
          áudio sai do computador. A voz escolhida vale para as respostas
          faladas no painel e na Home.
        </p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Voz das respostas</CardTitle>
          <CardDescription>
            Só aparecem vozes em português do Brasil instaladas no computador.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ConfigVozForm vozes={vozes} valor={valor} />
        </CardContent>
      </Card>
    </div>
  );
}
