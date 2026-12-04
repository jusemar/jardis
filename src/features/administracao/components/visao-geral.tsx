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

// Estado REAL das funcionalidades (atualizado na Etapa 11). Atualize quando cada item mudar.
// "implementado" = funcional e testado; "parcial" = estrutura pronta, falta algo para funcionar;
// "planejado" = ainda não existe.
type Situacao = "implementado" | "parcial" | "planejado";
const ROTULO_SITUACAO: Record<Situacao, string> = {
  implementado: "Implementado",
  parcial: "Parcial",
  planejado: "Planejado",
};
const VARIANTE_SITUACAO = {
  implementado: "outline",
  parcial: "secondary",
  planejado: "aviso",
} as const;

const FUNCIONALIDADES: ReadonlyArray<{
  item: string;
  situacao: Situacao;
  detalhe?: string;
}> = [
  { item: "Aplicação Next.js (App Router)", situacao: "implementado" },
  { item: "Autenticação (Better Auth)", situacao: "implementado" },
  {
    item: "Banco PostgreSQL + Drizzle (RLS por contexto)",
    situacao: "implementado",
  },
  {
    item: "Conversa por texto e voz",
    situacao: "implementado",
    detalhe: "modo seguro, sem ferramentas",
  },
  {
    item: "Conversa Geral integrada entre as empresas",
    situacao: "implementado",
  },
  {
    item: "Memória de longo prazo (aprendizado validado e histórico)",
    situacao: "implementado",
  },
  {
    item: "Recuperação de conhecimento (BM25 e tsvector)",
    situacao: "implementado",
  },
  {
    item: "Obsidian bidirecional e grafo de conhecimento",
    situacao: "implementado",
  },
  {
    item: "Busca semântica (pgvector)",
    situacao: "parcial",
    detalhe: "falta o modelo de embeddings (aguarda autorização)",
  },
  {
    item: "Agentes de fornecedores, cotações e compras",
    situacao: "planejado",
    detalhe: "próxima etapa",
  },
  {
    item: "Execução de ações (compras, envios, negociações)",
    situacao: "planejado",
  },
  { item: "Marketing da Netviu", situacao: "planejado" },
];

export function VisaoGeral() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 md:px-8">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">Visão geral</h1>
        <p className="text-muted-foreground text-sm">
          Estado real da plataforma. Conversas é o módulo funcional; os demais
          módulos estão planejados.
        </p>
      </header>

      <section aria-labelledby="titulo-fundacao" className="mb-10">
        <h2
          id="titulo-fundacao"
          className="text-muted-foreground mb-3 text-sm font-medium"
        >
          Estado das funcionalidades
        </h2>
        <Card className="py-2">
          <CardContent>
            <ul className="divide-y">
              {FUNCIONALIDADES.map(({ item, situacao, detalhe }) => (
                <li
                  key={item}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                >
                  <span>
                    {item}
                    {detalhe && (
                      <span className="text-muted-foreground">
                        {" "}
                        · {detalhe}
                      </span>
                    )}
                  </span>
                  <Badge variant={VARIANTE_SITUACAO[situacao]}>
                    {ROTULO_SITUACAO[situacao]}
                  </Badge>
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
