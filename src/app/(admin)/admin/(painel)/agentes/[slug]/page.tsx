import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DecisaoExperiencia,
  FormExperiencia,
} from "@/features/agentes/components/experiencias";
import { FormInteligenciaAgente } from "@/features/agentes/components/inteligencia-agente";
import { listarExperiencias } from "@/features/agentes/lib/experiencias";
import { definicaoDoAgente } from "@/features/agentes/lib/registro";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";
import { modeloPesquisaPadrao } from "@/features/pesquisa/lib/openai-web-search";
import { agenteIA } from "@/features/plataforma/constants/configuracoes";
import { pendenciasDoAgente } from "@/features/plataforma/lib/chamada-externa";
import { lerConfiguracao } from "@/features/plataforma/lib/configuracoes-servidor";

export const metadata: Metadata = { title: "Ficha profissional" };
export const dynamic = "force-dynamic";

const ROTULO_EXPERIENCIA: Record<string, string> = {
  correcao: "Correção",
  procedimento: "Procedimento",
  estrategia: "Estratégia",
  falha: "Falha",
  conhecimento: "Conhecimento",
  exemplo: "Exemplo",
};

function Lista({ itens }: { itens: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {itens.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  );
}

function Secao({
  titulo,
  children,
}: {
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{titulo}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">{children}</CardContent>
    </Card>
  );
}

// /admin/agentes/<slug>: ficha profissional (versionada no código) + experiência aprovada (banco).
export default async function PaginaFichaAgente({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const acesso = await obterAcesso();
  if (!acesso.permitido) redirect("/admin/entrar");
  const { slug } = await params;
  const def = definicaoDoAgente(slug);
  const f = def?.ficha;
  if (!def || !f) notFound();
  const proprietario = acesso.papel === "proprietario";
  const experiencias = await listarExperiencias(acesso.usuario.id, slug);
  // Inteligência do agente (modelo × ferramenta de pesquisa) e o que falta para funcionar DE FATO.
  const ia = agenteIA(
    await lerConfiguracao(acesso.usuario.id, "agentes").catch(() => ({})),
    slug,
  );
  const pendencias = proprietario
    ? await pendenciasDoAgente(
        acesso.usuario.id,
        ia,
        modeloPesquisaPadrao(ia.rotaPesquisa),
      ).catch(() => null)
    : null;
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <Link
        href="/admin/agentes"
        className="text-muted-foreground text-sm underline"
      >
        ← Agentes
      </Link>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">{f.identidade.nome}</h1>
        <p className="text-muted-foreground text-sm">
          {f.identidade.profissao} · Departamento de {f.identidade.departamento}{" "}
          · ficha {f.versao} ({f.atualizadaEm})
        </p>
        <p className="text-sm">
          <span className="font-medium">Missão: </span>
          {f.missao}
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <Secao titulo="Responsabilidades">
          <Lista itens={f.responsabilidades} />
        </Secao>
        <Secao titulo="Competências">
          <Lista itens={f.competencias} />
        </Secao>
      </div>

      <Secao titulo="Conhecimentos profissionais">
        {f.conhecimentos.map((c) => (
          <p key={c.tema}>
            <span className="font-medium">{c.tema}:</span> {c.conteudo}
          </p>
        ))}
      </Secao>

      <Secao titulo="Instruções permanentes">
        <Lista itens={f.instrucoesPermanentes} />
      </Secao>

      <Secao titulo="Metodologia (procedimentos operacionais)">
        {f.procedimentos.map((p) => (
          <div key={p.nome}>
            <p className="font-medium">{p.nome}</p>
            <ol className="list-decimal space-y-1 pl-5">
              {p.passos.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          </div>
        ))}
      </Secao>

      <Secao titulo="Inteligência e pesquisa (substituíveis)">
        <p className="text-xs">
          Configurado:{" "}
          <span className="font-medium">
            {ia.provedor === "ollama"
              ? `Qwen local (${ia.modelo || "qwen3.5:2b"})`
              : `${ia.provedor}/${ia.modelo || "modelo não escolhido"}`}
          </span>{" "}
          + pesquisa{" "}
          <span className="font-medium">
            {ia.pesquisa === "central"
              ? "pela central do Jardis (SerpApi/DuckDuckGo)"
              : `OpenAI Web Search (${ia.rotaPesquisa === "vercel" ? "via Vercel AI Gateway" : "direta"}, ${ia.modeloPesquisa || modeloPesquisaPadrao(ia.rotaPesquisa)})`}
          </span>
          . A ficha, as instruções, o conhecimento e as permissões não mudam com
          o modelo.
        </p>
        {pendencias &&
          (pendencias.modelo.length > 0 || pendencias.pesquisa.length > 0) && (
            <p className="text-warning text-xs">
              Ainda não operacional —{" "}
              {pendencias.modelo.length > 0 &&
                `modelo: ${pendencias.modelo.join("; ")} (as tarefas seguem com a alternativa). `}
              {pendencias.pesquisa.length > 0 &&
                `pesquisa: ${pendencias.pesquisa.join("; ")} (as tarefas usam a central).`}
            </p>
          )}
        {proprietario ? (
          <FormInteligenciaAgente slug={slug} valor={ia} />
        ) : (
          <p className="text-muted-foreground text-xs">
            Só o proprietário altera o modelo e a pesquisa do agente.
          </p>
        )}
      </Secao>

      <div className="grid gap-4 md:grid-cols-2">
        <Secao titulo="Ferramentas autorizadas">
          <Lista
            itens={f.ferramentasAutorizadas.map(
              (x) => `${x.ferramenta}: ${x.uso}`,
            )}
          />
          <p className="text-muted-foreground text-xs">
            Limites da tarefa: {def.limites.maxBuscas} consultas no máximo
            (ajustável em Configurações → Provedores e consumo),{" "}
            {def.limites.maxPaginas} páginas, {def.limites.maxChamadasModelo}{" "}
            chamadas ao modelo, {def.limites.maxSegundos} s.
          </p>
        </Secao>
        <Secao titulo="Permissões">
          <Lista itens={f.permissoes} />
        </Secao>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Secao titulo="Contrato de entrada">
          <Lista
            itens={f.contratoEntrada.map(
              (c) =>
                `${c.campo}${c.obrigatorio ? " (obrigatório)" : ""}: ${c.descricao}`,
            )}
          />
        </Secao>
        <Secao titulo="Contrato de saída">
          <Lista
            itens={f.contratoSaida.map((c) => `${c.campo}: ${c.descricao}`)}
          />
        </Secao>
      </div>

      <Secao titulo="Limites de autonomia">
        <p className="font-medium">Decide sozinho</p>
        <Lista itens={f.limitesAutonomia.autonomo} />
        <p className="font-medium">Só com aprovação</p>
        <Lista itens={f.limitesAutonomia.comAprovacao} />
        <p className="font-medium">Nunca</p>
        <Lista itens={f.limitesAutonomia.nunca} />
      </Secao>

      <div className="grid gap-4 md:grid-cols-2">
        <Secao titulo="Colaboração">
          <Lista itens={f.colaboracao} />
        </Secao>
        <Secao titulo="Memória especializada">
          <Lista itens={f.memoriaEspecializada} />
        </Secao>
      </div>

      <Secao titulo="Critérios de qualidade e indicadores">
        <Lista itens={f.criteriosQualidade} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 pt-2">
          {f.indicadores.map((x) => (
            <div key={x.nome} className="contents">
              <dt className="text-muted-foreground">{x.nome}</dt>
              <dd>{x.definicao}</dd>
            </div>
          ))}
        </dl>
      </Secao>

      <Secao titulo="Exemplos de comportamento esperado">
        {f.exemplosEsperados.map((x) => (
          <p key={x.pedido}>
            <span className="font-medium">“{x.pedido}”</span> —{" "}
            {x.comportamento}
          </p>
        ))}
      </Secao>

      <Secao titulo="Exemplos de falhas (e o correto)">
        {f.exemplosFalhas.map((x) => (
          <div key={x.situacao}>
            <p className="font-medium">{x.situacao}</p>
            <p>Por que é falha: {x.porque}</p>
            <p>Correto: {x.correto}</p>
          </div>
        ))}
      </Secao>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Experiência profissional</CardTitle>
          <CardDescription>
            Correções, procedimentos, estratégias, falhas, conhecimentos e
            exemplos. Só valem depois da aprovação do proprietário; nunca
            alteram instruções, permissões ou competências (essas mudam só numa
            nova versão da ficha).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {proprietario && <FormExperiencia agente={slug} />}
          {experiencias.length === 0 && (
            <p className="text-muted-foreground">
              Nenhuma experiência registrada ainda. Correções sobre empresas
              podem ser feitas na página de uma tarefa concluída.
            </p>
          )}
          <ul className="space-y-2">
            {experiencias.map((e) => (
              <li
                key={e.id}
                className="flex flex-wrap items-start justify-between gap-2 border-t pt-2"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                      {ROTULO_EXPERIENCIA[e.tipo] ?? e.tipo}
                    </Badge>
                    <Badge
                      variant={
                        e.estado === "aprovada"
                          ? "default"
                          : e.estado === "proposta"
                            ? "secondary"
                            : "outline"
                      }
                    >
                      {e.estado}
                    </Badge>
                    <span className="text-muted-foreground text-xs">
                      {e.criadaEm.toLocaleString("pt-BR")} · ficha{" "}
                      {e.versaoFicha}
                      {e.tarefaId && (
                        <>
                          {" "}
                          ·{" "}
                          <Link
                            className="underline"
                            href={`/admin/tarefas/${e.tarefaId}`}
                          >
                            tarefa
                          </Link>
                        </>
                      )}
                    </span>
                  </div>
                  <p>{e.conteudo}</p>
                </div>
                {proprietario && (
                  <DecisaoExperiencia id={e.id} estado={e.estado} />
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Secao titulo="Histórico da ficha">
        <Lista
          itens={f.historico.map(
            (h) => `${h.versao} (${h.data}): ${h.mudanca}`,
          )}
        />
      </Secao>
    </div>
  );
}
