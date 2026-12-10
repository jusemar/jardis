import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { exigirConfigurador } from "@/features/plataforma/lib/acesso-configuracoes";

export const metadata: Metadata = { title: "Configurações" };
export const dynamic = "force-dynamic";

const SECOES = [
  {
    href: "/admin/configuracoes/provedores",
    titulo: "Provedores e consumo",
    descricao:
      "Modelos de IA, pesquisa na internet (SerpApi e DuckDuckGo), consumo, custos e limites financeiros.",
  },
  {
    href: "/admin/configuracoes/voz",
    titulo: "Voz",
    descricao: "Voz e velocidade das respostas faladas, com prévia.",
  },
];

// /admin/configuracoes: só quem pode configurar a plataforma (hoje, o proprietário).
export default async function PaginaConfiguracoes() {
  const acesso = await exigirConfigurador();
  if (!acesso) redirect("/admin");
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Configurações</h1>
        <p className="text-muted-foreground text-sm">
          Alterações ficam registradas na auditoria. Credenciais nunca aparecem
          por inteiro.
        </p>
      </header>
      <div className="grid gap-4">
        {SECOES.map((s) => (
          <Link key={s.href} href={s.href}>
            <Card className="hover:bg-muted/40 transition-colors">
              <CardHeader>
                <CardTitle className="text-base">{s.titulo}</CardTitle>
                <CardDescription>{s.descricao}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
