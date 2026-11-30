import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { MODULOS_ADMIN } from "../constants/navegacao";

// Estado REAL da fundação (Etapa 10). Atualize quando cada item mudar.
const FUNDACAO = [
  { item: "Aplicação Next.js (App Router)", estado: "Instalada e testada" },
  { item: "Autenticação (Better Auth)", estado: "Funcional" },
  {
    item: "Banco PostgreSQL + Drizzle (RLS por contexto)",
    estado: "Funcional",
  },
  {
    item: "Conversa com o OpenJarvis (texto e voz)",
    estado: "Funcional, modo seguro sem ferramentas",
  },
  { item: "Memória de longo prazo e Obsidian", estado: "Próxima etapa" },
] as const;

export function VisaoGeral() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 md:px-8">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">Visão geral</h1>
        <p className="text-muted-foreground text-sm">
          Estrutura do painel administrativo. Os módulos ainda não são
          operacionais.
        </p>
      </header>

      <section aria-labelledby="titulo-fundacao" className="mb-10">
        <h2
          id="titulo-fundacao"
          className="text-muted-foreground mb-3 text-sm font-medium"
        >
          Estado da fundação
        </h2>
        <Card className="py-2">
          <CardContent>
            <ul className="divide-y">
              {FUNDACAO.map(({ item, estado }) => (
                <li
                  key={item}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                >
                  <span>{item}</span>
                  <Badge variant="outline">{estado}</Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="titulo-modulos">
        <h2
          id="titulo-modulos"
          className="text-muted-foreground mb-3 text-sm font-medium"
        >
          Módulos
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MODULOS_ADMIN.filter((m) => m.slug).map(
            ({ slug, rotulo, descricao, icone: Icone, operacional }) => (
              <Link
                key={slug}
                href={`/admin/${slug}`}
                className="focus-visible:outline-ring rounded-xl focus-visible:outline-2"
              >
                <Card className="hover:border-primary/40 h-full transition-colors">
                  <CardHeader>
                    <Icone className="text-primary size-5" aria-hidden="true" />
                    <CardTitle className="mt-2">{rotulo}</CardTitle>
                    <CardDescription>{descricao}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {operacional ? (
                      <Badge variant="outline">Funcional</Badge>
                    ) : (
                      <Badge variant="aviso">Planejado</Badge>
                    )}
                  </CardContent>
                </Card>
              </Link>
            ),
          )}
        </div>
      </section>
    </div>
  );
}
