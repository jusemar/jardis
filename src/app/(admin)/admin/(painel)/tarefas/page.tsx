import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { AtualizarEnquantoAtivas } from "@/features/agentes/components/atualizar-enquanto-ativas";
import {
  ESTADOS_EM_ANDAMENTO,
  ROTULO_AGENTE,
  ROTULO_ESTADO,
} from "@/features/agentes/constants/rotulos";
import { listarTarefasDoUsuario } from "@/features/agentes/queries/agentes.queries";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";

export const metadata: Metadata = { title: "Tarefas" };
export const dynamic = "force-dynamic";

// /admin/tarefas: tarefas reais dos agentes pedidas pelo usuário (RLS: só as próprias).
export default async function PaginaTarefas() {
  const acesso = await obterAcesso();
  if (!acesso.permitido) redirect("/admin/entrar");
  const tarefas = await listarTarefasDoUsuario(acesso);
  const ativas = tarefas.some((t) => ESTADOS_EM_ANDAMENTO.has(t.estado));
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <AtualizarEnquantoAtivas ativo={ativas} />
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Tarefas</h1>
        <p className="text-muted-foreground text-sm">
          Atividades dos agentes. O progresso mostra etapas realmente
          concluídas. Para pedir uma nova, use a{" "}
          <Link className="underline" href="/admin/conversas">
            conversa
          </Link>{" "}
          (por exemplo: “crie uma tarefa para pesquisar fornecedores de …”).
        </p>
      </header>
      {tarefas.length ? (
        <ul className="divide-y rounded-md border">
          {tarefas.map((t) => (
            <li key={t.id}>
              <Link
                href={`/admin/tarefas/${t.id}`}
                className="hover:bg-accent flex flex-wrap items-center gap-3 p-3"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {t.objetivo}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {ROTULO_AGENTE[t.agente] ?? t.agente} · {t.contexto} ·{" "}
                    {new Date(t.criadaEm).toLocaleString("pt-BR")}
                  </span>
                </span>
                <span className="text-muted-foreground text-xs">
                  {t.etapasConcluidas}/{t.etapasPrevistas} etapas
                </span>
                <Badge
                  variant={
                    t.estado === "falhou"
                      ? "aviso"
                      : t.estado === "concluida"
                        ? "default"
                        : "secondary"
                  }
                >
                  {ROTULO_ESTADO[t.estado]}
                </Badge>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">Nenhuma tarefa ainda.</p>
      )}
    </div>
  );
}
