import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  BotaoCancelar,
  BotaoIncorporar,
} from "@/features/agentes/components/acoes-tarefa";
import { AtualizarEnquantoAtivas } from "@/features/agentes/components/atualizar-enquanto-ativas";
import { FormCorrecao } from "@/features/agentes/components/experiencias";
import {
  ESTADOS_EM_ANDAMENTO,
  ROTULO_AGENTE,
  ROTULO_CONDICAO,
  ROTULO_ESTADO,
  ROTULO_FONTE,
} from "@/features/agentes/constants/rotulos";
import type { ResultadoAnalise } from "@/features/agentes/definicoes/analise-comercial";
import type {
  Informacao,
  ResultadoPesquisa,
} from "@/features/agentes/definicoes/pesquisa-fornecedores";
import { obterTarefaDoUsuario } from "@/features/agentes/queries/agentes.queries";
import type { FonteConsultada } from "@/features/agentes/types/agente";
import { obterAcesso } from "@/features/autenticacao/queries/obter-acesso";
import { TextoMarkdown } from "@/features/conversas/components/texto-markdown";

export const metadata: Metadata = { title: "Tarefa" };
export const dynamic = "force-dynamic";

function Infos({ rotulo, itens }: { rotulo: string; itens: Informacao[] }) {
  if (!itens.length) return null;
  return (
    <div>
      <span className="text-muted-foreground">{rotulo}: </span>
      {itens.map((i, n) => (
        <span key={n} title={i.trecho}>
          {n ? "; " : ""}
          {i.valor}{" "}
          <span className="text-muted-foreground text-xs">
            ({ROTULO_CONDICAO[i.condicao]})
          </span>
        </span>
      ))}
    </div>
  );
}

const ROTULO_TIPO_FORNECEDOR: Record<string, string> = {
  fabricante: "fabricante",
  distribuidor: "distribuidor",
  atacadista: "atacadista",
  importador: "importador",
  varejista: "varejista",
  prestador: "prestador de serviços",
  representante: "representante comercial",
  indeterminado: "tipo a confirmar",
};
const ROTULO_LOCAL: Record<string, string> = {
  confirmada: "localização confirmada",
  mencionada: "localização mencionada",
  nao_confirmada: "localização não confirmada",
  divergente: "fora da localização",
  nao_pedida: "",
};

function CartaoFornecedor({
  id,
  f,
  i,
  concluida,
  podeCorrigir,
}: {
  id: string;
  f: ResultadoPesquisa["fornecedores"][number];
  i: number;
  concluida: boolean;
  podeCorrigir: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {f.nome}
          {f.tipo && (
            <Badge variant="outline">
              {ROTULO_TIPO_FORNECEDOR[f.tipo] ?? f.tipo}
            </Badge>
          )}
          {f.situacao && (
            <Badge
              variant={f.situacao === "confirmado" ? "default" : "secondary"}
            >
              {f.situacao === "confirmado" ? "confirmado" : "a verificar"}
            </Badge>
          )}
          {f.confirmacao === "fonte_terceiros" && (
            <Badge variant="outline">confirmado por guia/mapa</Badge>
          )}
          {f.contatoAVerificar && (
            <Badge variant="aviso">contato a verificar</Badge>
          )}
          {f.mecanismo && (
            <Badge variant="outline">encontrado em: {f.mecanismo}</Badge>
          )}
          {!f.situacao && (
            <Badge variant="outline">
              {f.vendeOProduto === "sim"
                ? "oferece o produto"
                : "oferta do produto não confirmada"}
            </Badge>
          )}
          {f.conteudoSuspeito && (
            <Badge variant="aviso">conteúdo suspeito ignorado</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        <div>
          <span className="text-muted-foreground">
            {f.semSiteProprio ? "Fonte (sem site próprio): " : "Site: "}
          </span>
          <a
            className="underline"
            href={f.site}
            target="_blank"
            rel="noreferrer noopener nofollow"
          >
            {f.site}
          </a>
        </div>
        {f.cidade !== undefined && (
          <div>
            <span className="text-muted-foreground">Cidade: </span>
            {f.cidade ?? "não confirmada"}
            {f.localSituacao && ROTULO_LOCAL[f.localSituacao] && (
              <span
                className="text-muted-foreground text-xs"
                title={f.localEvidencia ?? undefined}
              >
                {" "}
                ({ROTULO_LOCAL[f.localSituacao]})
              </span>
            )}
          </div>
        )}
        {f.tipoEvidencias && f.tipoEvidencias.length > 0 && (
          <Infos rotulo="Evidência do tipo" itens={f.tipoEvidencias} />
        )}
        <Infos rotulo="Telefone" itens={f.contatos.telefones} />
        <Infos rotulo="WhatsApp" itens={f.whatsapp ?? []} />
        <Infos rotulo="E-mail" itens={f.contatos.emails} />
        <Infos rotulo="Endereço" itens={f.enderecos ?? []} />
        {!f.cidade && <Infos rotulo="Localização" itens={f.localizacao} />}
        <Infos rotulo="CNPJ" itens={f.cnpj} />
        <Infos
          rotulo="Preço publicado (anúncio, não é cotação)"
          itens={f.precosPublicados}
        />
        <Infos rotulo="Condições publicadas" itens={f.condicoesPublicadas} />
        {f.pendencias && f.pendencias.length > 0 && (
          <p className="text-warning">
            Falta verificar: {f.pendencias.join("; ")}.
          </p>
        )}
        {f.correcao && (
          <p className="text-muted-foreground">
            Correção aprovada aplicada: {f.correcao}
          </p>
        )}
        {f.divergencias.map((x) => (
          <p key={x} className="text-warning">
            Divergência: {x}
          </p>
        ))}
        {f.outrasFontes && f.outrasFontes.length > 0 && (
          <p className="text-muted-foreground text-xs">
            Também em: {f.outrasFontes.join(", ")}
          </p>
        )}
        {f.naoEncontrado.length > 0 && (
          <p className="text-muted-foreground">
            Não encontrado: {f.naoEncontrado.join(", ")}.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {concluida && <BotaoIncorporar id={id} indice={i} />}
          {concluida && podeCorrigir && (
            <FormCorrecao tarefaId={id} nome={f.nome} url={f.site} />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function Pesquisa({
  id,
  d,
  concluida,
  podeCorrigir,
}: {
  id: string;
  d: ResultadoPesquisa;
  concluida: boolean;
  podeCorrigir: boolean;
}) {
  const indexados = d.fornecedores.map((f, i) => ({ f, i }));
  const confirmados = indexados.filter((x) => x.f.situacao !== "provavel");
  const provaveis = indexados.filter((x) => x.f.situacao === "provavel");
  return (
    <div className="space-y-4">
      {d.interpretacao && (
        <div className="text-muted-foreground space-y-1 text-xs">
          {d.interpretacao.premissas.map((p) => (
            <p key={p}>Premissa: {p}</p>
          ))}
          {d.interpretacao.restricoes.length > 0 && (
            <p>Restrições: {d.interpretacao.restricoes.join("; ")}</p>
          )}
        </div>
      )}
      <p className="text-muted-foreground text-xs">
        Consultas:{" "}
        {d.buscas?.length
          ? d.buscas.map((b) => `“${b.consulta}” (${b.mecanismo})`).join(", ")
          : d.consultas.map((c) => `“${c}”`).join(", ")}{" "}
        · ferramenta: {d.ferramenta}
        {d.consumo
          ? ` · ${d.consumo.consultas}/${d.consumo.limite} consultas${d.consumo.provedores.length ? ` (${d.consumo.provedores.join(", ")})` : ""}${d.consumo.doCache ? `, ${d.consumo.doCache} do cache` : ""} · ${d.consumo.paginasLidas}/${d.consumo.limitePaginas} páginas`
          : ""}{" "}
        · pesquisado em {new Date(d.pesquisadoEm).toLocaleString("pt-BR")}
        {d.versaoFicha ? ` · ficha ${d.versaoFicha}` : ""}
      </p>
      {d.cobertura && d.cobertura.length > 0 && (
        <p className="text-xs">
          Cobertura:{" "}
          {d.cobertura
            .map(
              (c) =>
                `${c.localizacao}: ${c.confirmados} confirmado(s), ${c.provaveis} a verificar`,
            )
            .join(" · ")}
          {d.encerramento ? ` — ${d.encerramento}` : ""}
        </p>
      )}
      {d.estrategias && d.estrategias.length > 0 && (
        <div className="text-xs">
          <span className="font-medium">Avaliação e reformulação: </span>
          {d.estrategias
            .map(
              (e) =>
                `“${e.consulta}”${e.mecanismo ? ` [${e.mecanismo}]` : ""} — ${e.motivo} (${e.novos} candidato(s) novo(s))`,
            )
            .join(" · ")}
        </div>
      )}
      {confirmados.length > 0 && d.versaoFicha && (
        <h3 className="font-medium">Confirmados</h3>
      )}
      {confirmados.map(({ f, i }) => (
        <CartaoFornecedor
          key={f.site}
          id={id}
          f={f}
          i={i}
          concluida={concluida}
          podeCorrigir={podeCorrigir}
        />
      ))}
      {provaveis.length > 0 && (
        <h3 className="font-medium">A verificar (evidência incompleta)</h3>
      )}
      {provaveis.map(({ f, i }) => (
        <CartaoFornecedor
          key={f.site}
          id={id}
          f={f}
          i={i}
          concluida={concluida}
          podeCorrigir={podeCorrigir}
        />
      ))}
      {d.descartados && d.descartados.length > 0 && (
        <div className="space-y-1 text-sm">
          <h3 className="font-medium">Descartados</h3>
          <ul className="space-y-1">
            {d.descartados.map((x) => (
              <li key={x.url} className="flex flex-wrap items-center gap-2">
                <a
                  className="underline"
                  href={x.url}
                  target="_blank"
                  rel="noreferrer noopener nofollow"
                >
                  {x.nome}
                </a>
                <span className="text-muted-foreground" title={x.evidencia}>
                  — {x.motivo}
                </span>
                {concluida && podeCorrigir && (
                  <FormCorrecao tarefaId={id} nome={x.nome} url={x.url} />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {d.marketplaces.length > 0 && (
        <div className="text-sm">
          <h3 className="font-medium">
            Anúncios em marketplaces (vendedores terceiros, não verificados)
          </h3>
          <ul className="list-disc pl-5">
            {d.marketplaces.map((m) => (
              <li key={m.url}>
                <a
                  className="underline"
                  href={m.url}
                  target="_blank"
                  rel="noreferrer noopener nofollow"
                >
                  {m.titulo}
                </a>
                {m.precos.length
                  ? ` — preço no resumo do buscador: ${m.precos.join(", ")}`
                  : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      {d.avisos.map((a) => (
        <p key={a} className="text-muted-foreground text-xs">
          {a}
        </p>
      ))}
    </div>
  );
}

function Analise({ d }: { d: ResultadoAnalise }) {
  return (
    <div className="space-y-3 text-sm">
      <p>
        {d.comparacaoPrecos.observacao}
        {d.comparacaoPrecos.menor &&
          ` Menor: ${d.comparacaoPrecos.menor.texto} (${d.comparacaoPrecos.menor.nome}).`}
        {d.comparacaoPrecos.maior &&
          ` Maior: ${d.comparacaoPrecos.maior.texto} (${d.comparacaoPrecos.maior.nome}).`}
      </p>
      {d.duplicidades.length > 0 && (
        <p>
          Duplicidades:{" "}
          {d.duplicidades
            .map((x) => `${x.grupo.join(" = ")} (mesmo ${x.motivo})`)
            .join("; ")}
        </p>
      )}
      <table className="w-full text-left text-xs">
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-1">Fornecedor</th>
            <th>Fonte</th>
            <th>Dados públicos</th>
            <th>Preço comparável</th>
            <th>Lacunas</th>
          </tr>
        </thead>
        <tbody>
          {d.avaliados.map((a) => (
            <tr key={a.site} className="border-t align-top">
              <td className="py-1">{a.nome}</td>
              <td title={a.motivoQualidade}>{a.qualidadeFonte}</td>
              <td>{a.completude}/5</td>
              <td>{a.preco?.texto ?? a.precoObservacao ?? "—"}</td>
              <td>{a.lacunas.join(", ") || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {d.recomendacoes.length > 0 && (
        <div>
          <h3 className="font-medium">Recomendações</h3>
          {d.recomendacoes.map((r) => (
            <p key={r}>{r}</p>
          ))}
        </div>
      )}
      {d.limitacoes.map((l) => (
        <p key={l} className="text-muted-foreground text-xs">
          {l}
        </p>
      ))}
    </div>
  );
}

// /admin/tarefas/<id>: objetivo, empresa, agente, estado, etapas reais, resultados, fontes, erros e histórico.
export default async function PaginaTarefa({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const acesso = await obterAcesso();
  if (!acesso.permitido) redirect("/admin/entrar");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const t = await obterTarefaDoUsuario(acesso, id.data);
  if (!t) notFound();
  const ativa = ESTADOS_EM_ANDAMENTO.has(t.estado);
  const resultado = t.resultado as {
    resumo?: string;
    dados?: unknown;
    fontes?: FonteConsultada[];
  } | null;
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <AtualizarEnquantoAtivas ativo={ativa} />
      <Link
        href="/admin/tarefas"
        className="text-muted-foreground text-sm underline"
      >
        ← Tarefas
      </Link>
      <header className="space-y-2">
        <h1 className="text-xl font-semibold">{t.objetivo}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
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
          <span>{ROTULO_AGENTE[t.agente] ?? t.agente}</span>
          <span className="text-muted-foreground">· {t.contexto}</span>
          <span className="text-muted-foreground">
            · {t.etapasConcluidas}/{t.etapasPrevistas} etapas
            {t.etapaAtual ? ` · agora: ${t.etapaAtual}` : ""}
          </span>
          {t.modelo && (
            <span className="text-muted-foreground">
              · modelo usado: {t.modelo}
            </span>
          )}
          {ativa && !t.cancelamentoSolicitado && <BotaoCancelar id={t.id} />}
          {ativa && t.cancelamentoSolicitado && (
            <span className="text-warning">cancelamento solicitado</span>
          )}
        </div>
        {t.erro && <p className="text-warning text-sm">Erro: {t.erro}</p>}
        {t.filhas.map((f) => (
          <p key={f.id} className="text-sm">
            Tarefa seguinte:{" "}
            <Link className="underline" href={`/admin/tarefas/${f.id}`}>
              {ROTULO_AGENTE[f.agente] ?? f.agente}
            </Link>{" "}
            ({ROTULO_ESTADO[f.estado]})
          </p>
        ))}
        {t.tarefaPaiId && (
          <p className="text-sm">
            Origem:{" "}
            <Link
              className="underline"
              href={`/admin/tarefas/${t.tarefaPaiId}`}
            >
              tarefa anterior
            </Link>
          </p>
        )}
      </header>

      {resultado?.resumo && (
        <section className="space-y-3">
          <h2 className="font-medium">Resultado</h2>
          <div className="text-sm">
            <TextoMarkdown texto={resultado.resumo} />
          </div>
          {t.agente === "pesquisa-fornecedores" && resultado.dados ? (
            <Pesquisa
              id={t.id}
              d={resultado.dados as ResultadoPesquisa}
              concluida={t.estado === "concluida"}
              podeCorrigir={acesso.papel === "proprietario"}
            />
          ) : null}
          {t.agente === "analise-comercial" && resultado.dados ? (
            <Analise d={resultado.dados as ResultadoAnalise} />
          ) : null}
        </section>
      )}

      {resultado?.fontes && resultado.fontes.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Fontes consultadas</h2>
          <ul className="space-y-1 text-xs">
            {resultado.fontes.map((f) => (
              <li key={f.url}>
                <a
                  className="underline"
                  href={f.url}
                  target="_blank"
                  rel="noreferrer noopener nofollow"
                >
                  {f.titulo || f.url}
                </a>{" "}
                — {ROTULO_FONTE[f.situacao] ?? f.situacao}
                {f.detalhe ? ` (${f.detalhe})` : ""} ·{" "}
                {new Date(f.consultadaEm).toLocaleString("pt-BR")}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-medium">Histórico de execução</h2>
        <ol className="space-y-1 text-xs">
          {t.eventos.map((e, i) => (
            <li key={i} className="flex gap-2">
              <span className="text-muted-foreground shrink-0 tabular-nums">
                {new Date(e.em).toLocaleTimeString("pt-BR")}
              </span>
              <span>{e.descricao}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
