import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { definicaoDoAgente } from "@/features/agentes/lib/registro";
import { listarAgentes } from "@/features/agentes/queries/agentes.queries";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";

export const metadata: Metadata = { title: "Agentes" };
export const dynamic = "force-dynamic";

// /admin/agentes: agentes REAIS registrados (definição no código + configuração no banco).
export default async function PaginaAgentes() {
  const acesso = await obterAcesso();
  if (!acesso.permitido) redirect("/admin/entrar");
  const agentes = await listarAgentes(acesso);
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Agentes</h1>
        <p className="text-muted-foreground text-sm">
          Agentes especializados do Jardis. Eles trabalham por tarefas, com as
          permissões de quem pediu, e só fazem pesquisa e análise de informações
          públicas nesta etapa. Peça pela conversa; acompanhe em{" "}
          <Link className="underline" href="/admin/tarefas">
            Tarefas
          </Link>
          .
        </p>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        {agentes.map((a) => (
          <Card key={a.slug}>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>{a.nome}</CardTitle>
                <Badge variant={a.estado === "ativo" ? "default" : "aviso"}>
                  {a.estado === "ativo" ? "Ativo" : "Pausado"}
                </Badge>
              </div>
              <CardDescription>{a.especialidade}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p>{a.descricao}</p>
              {definicaoDoAgente(a.slug)?.ficha && (
                <Link className="underline" href={`/admin/agentes/${a.slug}`}>
                  Ver ficha profissional (
                  {definicaoDoAgente(a.slug)!.ficha!.identidade.profissao},
                  ficha {definicaoDoAgente(a.slug)!.ficha!.versao})
                </Link>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="text-muted-foreground">Modelo</dt>
                <dd>
                  {a.modelo
                    ? `${a.modelo} (${a.provedor}, local)`
                    : "Sem modelo de linguagem (determinístico)"}
                </dd>
                <dt className="text-muted-foreground">Ferramentas</dt>
                <dd>
                  {a.ferramentas.length ? a.ferramentas.join(", ") : "nenhuma"}
                </dd>
                {a.limites && (
                  <>
                    <dt className="text-muted-foreground">Limites</dt>
                    <dd>
                      {a.limites.maxSegundos} s · {a.limites.maxBuscas} buscas ·{" "}
                      {a.limites.maxPaginas} páginas ·{" "}
                      {a.limites.maxChamadasModelo} chamadas ao modelo
                    </dd>
                  </>
                )}
                <dt className="text-muted-foreground">Ações externas</dt>
                <dd>
                  Nenhuma habilitada
                  {a.acoesComAprovacao.length
                    ? ` (futuras, só com aprovação: ${a.acoesComAprovacao.join(", ")})`
                    : ""}
                </dd>
                <dt className="text-muted-foreground">Suas tarefas</dt>
                <dd>
                  {a.ativas} em andamento · {a.total} no total
                  {a.ultima
                    ? ` · última em ${new Date(a.ultima).toLocaleString("pt-BR")}`
                    : ""}
                </dd>
              </dl>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
