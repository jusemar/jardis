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
import {
  MODELOS_VERIFICADOS,
  WEB_SEARCH_OPENAI_POR_MIL_USD,
} from "@/features/motores/constants/modelos-verificados";
import {
  BotaoRemoverPreco,
  BotaoSincronizarGateway,
  BotaoSincronizarSerpApi,
  FormCredencial,
  FormIA,
  FormOrcamento,
  FormPesquisa,
  FormPreco,
} from "@/features/plataforma/components/formularios";
import { exigirConfigurador } from "@/features/plataforma/lib/acesso-configuracoes";
import {
  dadosPainelProvedores,
  metricasLeves,
} from "@/features/plataforma/queries/painel.queries";

export const metadata: Metadata = { title: "Provedores e consumo" };
export const dynamic = "force-dynamic";

const fmtData = (v: string | Date | null | undefined) =>
  v
    ? new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })
    : "—";
const fmtUSD = (v: number) =>
  `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
const ND = <span className="text-muted-foreground">não disponível</span>;

const ROTULO_ESTADO_IA: Record<
  string,
  [string, "default" | "secondary" | "outline" | "aviso"]
> = {
  ativo: ["Selecionado e liberado", "default"],
  disponivel: ["Liberado para uso autorizado", "secondary"],
  configurado_desativado: ["Configurado, não liberado", "aviso"],
  nao_configurado: ["Não configurado", "outline"],
  nao_implementado: ["Adaptador não implementado", "outline"],
};

const MOTIVO_BLOQUEIO: Record<string, string> = {
  saldo_nao_confirmado: "saldo não confirmado (atualize o saldo)",
  franquia_esgotada: "franquia esgotada até a renovação",
  limite_por_hora: "limite por hora atingido",
  plano_pago_sem_autorizacao: "plano pago sem autorização de serviços pagos",
};

// /admin/configuracoes/provedores — Provedores e consumo (inspirado na tela Settings do OpenJarvis).
export default async function PaginaProvedores() {
  const acesso = await exigirConfigurador();
  if (!acesso) redirect("/admin");
  const [d, m] = await Promise.all([
    dadosPainelProvedores(acesso.usuario.id),
    metricasLeves(),
  ]);
  const conta = d.serpapi.conta;
  const usadoPct =
    conta?.pesquisasPorMes && conta.restantesDoPlano != null
      ? Math.min(
          100,
          Math.round(
            ((conta.pesquisasPorMes - conta.restantesDoPlano) /
              conta.pesquisasPorMes) *
              100,
          ),
        )
      : null;

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <header className="space-y-1">
        <p className="text-muted-foreground text-xs">
          <Link href="/admin/configuracoes" className="underline">
            Configurações
          </Link>{" "}
          → Provedores e consumo
        </p>
        <h1 className="text-2xl font-semibold">Provedores e consumo</h1>
        <p className="text-muted-foreground text-sm">
          Inteligência artificial, pesquisa na internet, consumo e limites.
          Valores vêm da telemetria do Jardis e da conta oficial do provedor; o
          que não existe aparece como “não disponível”, nunca como zero.
        </p>
      </header>

      {/* ── IA ─────────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Inteligência artificial</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {d.provedoresIA.map((p) => {
            const [rotulo, variante] = ROTULO_ESTADO_IA[p.estado];
            const usos = d.usoIA.filter((u) => u.provedor === p.id);
            const chamadas = usos.reduce((s, u) => s + u.chamadas, 0);
            const falhas = usos.reduce((s, u) => s + u.falhas, 0);
            const comTokens = usos.reduce((s, u) => s + u.com_tokens, 0);
            const custo = usos.reduce((s, u) => s + Number(u.custo ?? 0), 0);
            const latencia = usos.find(
              (u) => u.latencia_media != null,
            )?.latencia_media;
            return (
              <Card key={p.id}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">{p.nome}</CardTitle>
                    <Badge variant={variante}>{rotulo}</Badge>
                  </div>
                  <CardDescription>
                    {p.local
                      ? "Local (sem custo de API)"
                      : "Remoto (pago por uso)"}{" "}
                    · modelo: {p.modelo ?? "não configurado"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p className="text-muted-foreground text-xs">{p.motivo}</p>
                  {!p.local && (
                    <p className="text-xs">
                      Credencial: {p.credencial?.mascara ?? "ausente"} ·
                      autorização: {p.autorizado ? "sim" : "não"} · preço:{" "}
                      {p.preco ? (
                        <a
                          className="underline"
                          href={p.preco.fonte}
                          rel="noreferrer"
                          target="_blank"
                        >
                          {p.preco.entradaPorMilhaoUSD}/
                          {p.preco.saidaPorMilhaoUSD} USD por 1M (versão{" "}
                          {p.preco.versao}, {p.preco.atualizadoEm})
                        </a>
                      ) : (
                        "sem fonte registrada"
                      )}
                    </p>
                  )}
                  <p className="text-xs">
                    Neste mês: {chamadas} chamada(s), {falhas} falha(s) ·
                    latência média:{" "}
                    {latencia != null
                      ? `${(latencia / 1000).toFixed(1)} s`
                      : ND}{" "}
                    · tokens:{" "}
                    {comTokens
                      ? `${usos.reduce((s, u) => s + (u.tokens_entrada ?? 0), 0)} entrada / ${usos.reduce((s, u) => s + (u.tokens_saida ?? 0), 0)} saída`
                      : ND}
                    {!p.local && <> · custo estimado: {fmtUSD(custo)}</>}
                  </p>
                  {p.id === "vercel" && (
                    <div className="space-y-1 text-xs">
                      <p>
                        Saldo informado pelo Gateway:{" "}
                        {d.gateway
                          ? `${fmtUSD(d.gateway.saldoUSD)} (usado ${fmtUSD(d.gateway.usadoUSD)}${d.gateway.tokenPass ? `; Token Pass ${fmtUSD(d.gateway.tokenPass.restanteUSD)}` : ""}) · sincronizado em ${fmtData(d.gateway.sincronizadoEm)}`
                          : ND}
                      </p>
                      <p className="text-muted-foreground">
                        O saldo não separa crédito gratuito de crédito comprado;
                        o valor do crédito gratuito mensal não é publicado na
                        documentação. Comprar créditos muda a conta para o plano
                        pago. O Jardis não compra, não recarrega e não ativa
                        recarga automática: toda chamada passa pelos limites
                        abaixo.
                      </p>
                      {p.credencial && <BotaoSincronizarGateway />}
                    </div>
                  )}
                  {!p.local && p.implementado && (
                    <FormCredencial
                      provedor={p.id}
                      mascara={p.credencial?.mascara ?? null}
                      {...(p.id === "vercel" && {
                        ajuda:
                          "Chave do AI Gateway (Vercel → AI Gateway → API Keys), criada só para o Jardis. Fica cifrada no servidor.",
                      })}
                    />
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Modelos avaliados (referência verificada em 2026-12-11)
            </CardTitle>
            <CardDescription>
              Dados da documentação oficial, sem chamadas reais. Nada aqui está
              habilitado: um modelo só responde com credencial, autorização,
              preço registrado e orçamento. A escolha por agente fica na ficha
              de cada agente.
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b">
                  <th className="py-1 pr-2">Modelo</th>
                  <th className="py-1 pr-2">Identificadores</th>
                  <th className="py-1 pr-2">USD/1M (entrada/cache/saída)</th>
                  <th className="py-1 pr-2">Web Search nativa</th>
                  <th className="py-1">Situação e privacidade</th>
                </tr>
              </thead>
              <tbody>
                {MODELOS_VERIFICADOS.map((m) => (
                  <tr key={m.chave} className="border-b align-top">
                    <td className="py-1 pr-2 font-medium">
                      {m.nome}
                      <div className="text-muted-foreground font-normal">
                        {m.fabricante}
                      </div>
                    </td>
                    <td className="py-1 pr-2 font-mono">
                      {Object.entries(m.ids).map(([r, id]) => (
                        <div key={r}>
                          {r}: {id}
                        </div>
                      ))}
                    </td>
                    <td className="py-1 pr-2">
                      {m.preco ? (
                        <>
                          <a
                            className="underline"
                            href={m.preco.fonte}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {m.preco.entrada} / {m.preco.cacheEntrada ?? "—"} /{" "}
                            {m.preco.saida}
                          </a>
                          {m.preco.observacao && (
                            <div className="text-muted-foreground">
                              {m.preco.observacao}
                            </div>
                          )}
                        </>
                      ) : (
                        "local, sem custo de API"
                      )}
                    </td>
                    <td className="py-1 pr-2">
                      {m.webSearchNativo
                        ? `sim (US$ ${WEB_SEARCH_OPENAI_POR_MIL_USD}/1.000 chamadas + tokens)`
                        : "não"}
                    </td>
                    <td className="py-1">
                      {m.situacao}
                      <div className="text-muted-foreground">
                        {m.privacidade}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Seleção e autorização</CardTitle>
            <CardDescription>
              O provedor nunca altera permissões, identidade ou memória do
              Jardis. Falha do local nunca vira chamada paga automática.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <FormIA
              valor={d.ia}
              implementados={d.provedoresIA
                .filter((p) => p.implementado)
                .map((p) => p.id)}
            />
            <div className="space-y-2">
              <h3 className="text-sm font-medium">
                Preços dos modelos (com fonte, versão e data)
              </h3>
              {d.ia.precos.length ? (
                <ul className="space-y-1 text-xs">
                  {d.ia.precos.map((p) => (
                    <li key={`${p.provedor}/${p.modelo}`}>
                      {p.provedor}/{p.modelo}: entrada {p.entradaPorMilhaoUSD},
                      saída {p.saidaPorMilhaoUSD}
                      {p.cacheEntradaPorMilhaoUSD != null &&
                        `, cache ${p.cacheEntradaPorMilhaoUSD}`}{" "}
                      USD por 1M
                      {p.pesquisaPorMilUSD != null &&
                        ` · web search ${p.pesquisaPorMilUSD} USD/1.000`}{" "}
                      · {p.modalidade.replaceAll("_", " ")}
                      {p.validoAte && ` até ${p.validoAte}`} —{" "}
                      <a
                        className="underline"
                        href={p.fonte}
                        target="_blank"
                        rel="noreferrer"
                      >
                        fonte
                      </a>{" "}
                      (versão {p.versao}, {p.atualizadoEm})
                      <BotaoRemoverPreco
                        provedor={p.provedor}
                        modelo={p.modelo}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-xs">
                  Nenhum preço registrado. Sem preço com fonte, nenhum provedor
                  pago é usado.
                </p>
              )}
              <FormPreco />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* ── Pesquisa ─────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Pesquisa na internet</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">
                  SerpApi (Google, Google Maps e Bing)
                </CardTitle>
                <Badge
                  variant={
                    !d.serpapi.configurada
                      ? "outline"
                      : d.serpapi.bloqueio || !d.serpapi.ativa
                        ? "aviso"
                        : "default"
                  }
                >
                  {!d.serpapi.configurada
                    ? "Não configurado"
                    : !d.serpapi.ativa
                      ? "Desativado"
                      : d.serpapi.bloqueio
                        ? "Bloqueado"
                        : "Em uso"}
                </Badge>
              </div>
              <CardDescription>
                Provedor principal quando configurado e com franquia. Mecanismo:{" "}
                {d.pesquisa.mecanismoPreferido === "google" ? "Google" : "Bing"}
                .
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {d.serpapi.configurada ? (
                <>
                  {d.serpapi.bloqueio && (
                    <p className="text-warning text-xs">
                      Bloqueio:{" "}
                      {MOTIVO_BLOQUEIO[d.serpapi.bloqueio] ??
                        d.serpapi.bloqueio}
                      . As pesquisas usam o DuckDuckGo.
                    </p>
                  )}
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                    <dt>Plano</dt>
                    <dd>{conta?.plano ?? ND}</dd>
                    <dt>Custo do plano</dt>
                    <dd>
                      {conta?.precoMensalUSD != null
                        ? `${fmtUSD(conta.precoMensalUSD)}/mês`
                        : ND}
                    </dd>
                    <dt>Franquia do mês</dt>
                    <dd>{conta?.pesquisasPorMes ?? ND}</dd>
                    <dt>Usadas (oficial)</dt>
                    <dd>{conta?.usoDoMes ?? ND}</dd>
                    <dt>Restantes do plano</dt>
                    <dd>{conta?.restantesDoPlano ?? ND}</dd>
                    <dt>Créditos extras (pagos)</dt>
                    <dd>{conta?.creditosExtras ?? ND}</dd>
                    <dt>Renovação</dt>
                    <dd>{conta?.renovacao ?? ND}</dd>
                    <dt>Limite por hora</dt>
                    <dd>
                      {conta?.limitePorHora != null
                        ? `${conta.pesquisasNaHora ?? "?"} de ${conta.limitePorHora}`
                        : ND}
                    </dd>
                    <dt>Última sincronização</dt>
                    <dd>{fmtData(d.serpapi.sincronizadoEm)}</dd>
                    <dt>Registradas pelo Jardis (mês)</dt>
                    <dd>
                      {d.serpapi.local.sucessos} sucesso(s),{" "}
                      {d.serpapi.local.falhas} falha(s), {d.serpapi.local.cache}{" "}
                      do cache
                    </dd>
                    <dt>Por mecanismo (mês)</dt>
                    <dd>
                      {d.serpapi.porMecanismo.length
                        ? d.serpapi.porMecanismo
                            .map(
                              (m) =>
                                `${m.mecanismo}: ${m.sucessos} sucesso(s)${m.falhas ? `, ${m.falhas} falha(s)` : ""}${m.cache ? `, ${m.cache} do cache` : ""}`,
                            )
                            .join(" · ")
                        : "nenhuma pesquisa"}
                    </dd>
                    <dt>Divergência</dt>
                    <dd>
                      {d.serpapi.divergencia == null
                        ? ND
                        : d.serpapi.divergencia === 0
                          ? "nenhuma"
                          : `${d.serpapi.divergencia > 0 ? "+" : ""}${d.serpapi.divergencia} (o oficial conta o ciclo do plano e usos fora do Jardis)`}
                    </dd>
                  </dl>
                  {usadoPct != null && (
                    <div
                      className="bg-muted h-2 w-full overflow-hidden rounded"
                      role="progressbar"
                      aria-valuenow={usadoPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Franquia usada"
                    >
                      <div
                        className="bg-primary h-full"
                        style={{ width: `${usadoPct}%` }}
                      />
                    </div>
                  )}
                  <BotaoSincronizarSerpApi />
                </>
              ) : (
                <p className="text-muted-foreground text-xs">
                  Sem conta configurada: as pesquisas usam o DuckDuckGo. Nenhum
                  saldo é exibido porque não há conta para consultar.
                </p>
              )}
              <FormCredencial
                provedor="serpapi"
                mascara={d.serpapi.credencial?.mascara ?? null}
                ajuda="Chave da conta GRATUITA da SerpApi (serpapi.com → Dashboard → API key). Fica cifrada no servidor."
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">DuckDuckGo</CardTitle>
                <Badge
                  variant={
                    d.pesquisa.duckduckgoAutomatico ? "secondary" : "outline"
                  }
                >
                  {d.pesquisa.duckduckgoAutomatico
                    ? "Alternativa automática"
                    : "Desativado"}
                </Badge>
              </div>
              <CardDescription>
                Gratuito, sem cobrança de API, sem disponibilidade garantida
                (pode bloquear buscas automatizadas). Usado quando a SerpApi não
                está configurada, sem franquia, bloqueada ou falha.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                <dt>Pesquisas do Jardis (mês)</dt>
                <dd>{d.duckduckgo.total}</dd>
                <dt>Sucessos</dt>
                <dd>{d.duckduckgo.sucessos}</dd>
                <dt>Falhas</dt>
                <dd>{d.duckduckgo.falhas}</dd>
                <dt>Último uso</dt>
                <dd>{fmtData(d.duckduckgo.ultimoUso)}</dd>
              </dl>
            </CardContent>
          </Card>
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Estratégia de pesquisa</CardTitle>
            <CardDescription>
              A mesma pesquisa não é feita nos dois mecanismos. Resultados
              repetidos são reaproveitados do cache (sem consumo).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FormPesquisa valor={d.pesquisa} />
          </CardContent>
        </Card>
      </section>

      {/* ── Consumo e custos ─────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Consumo e custos</h2>
        <Card>
          <CardContent className="space-y-2 pt-6 text-sm">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
              <dt>Custo estimado hoje</dt>
              <dd>{fmtUSD(d.gasto.diaUSD)}</dd>
              <dt>Custo estimado no mês</dt>
              <dd>{fmtUSD(d.gasto.mesUSD)}</dd>
              <dt>Reservado em andamento</dt>
              <dd>{fmtUSD(d.gasto.reservadoUSD)}</dd>
              <dt>Valor faturado oficial</dt>
              <dd>{ND}</dd>
            </dl>
            {d.usoPorAgente.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b">
                      <th className="py-1 pr-2">Agente</th>
                      <th className="py-1 pr-2">Provedor/modelo</th>
                      <th className="py-1 pr-2">Chamadas (tarefas)</th>
                      <th className="py-1 pr-2">
                        Tokens entrada/cache/saída (raciocínio)
                      </th>
                      <th className="py-1 pr-2">Buscas da web search</th>
                      <th className="py-1">Custo estimado / informado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.usoPorAgente.map((u) => (
                      <tr
                        key={`${u.agente}/${u.provedor}/${u.modelo}/${u.mecanismo}`}
                        className="border-b"
                      >
                        <td className="py-1 pr-2">{u.agente}</td>
                        <td className="py-1 pr-2">
                          {u.provedor}/{u.modelo ?? "?"}
                          {u.mecanismo ? ` · ${u.mecanismo}` : ""}
                        </td>
                        <td className="py-1 pr-2">
                          {u.chamadas} ({u.tarefas})
                        </td>
                        <td className="py-1 pr-2">
                          {u.tokens_entrada ?? "n/d"}/{u.tokens_cache ?? "n/d"}/
                          {u.tokens_saida ?? "n/d"}
                          {u.tokens_raciocinio != null &&
                            ` (${u.tokens_raciocinio}, já incluídos na saída)`}
                        </td>
                        <td className="py-1 pr-2">{u.pesquisas ?? "—"}</td>
                        <td className="py-1">
                          {u.custo != null ? fmtUSD(Number(u.custo)) : "n/d"} /{" "}
                          {u.custo_informado != null
                            ? fmtUSD(Number(u.custo_informado))
                            : "não informado"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-muted-foreground text-xs">
              Custo estimado = tokens informados pelo provedor × preço
              registrado (com fonte). Processamento local e a franquia gratuita
              da SerpApi não têm custo de API. O valor faturado só existe na
              fatura do provedor e não é inventado aqui.
            </p>
          </CardContent>
        </Card>
      </section>

      {/* ── Limites ──────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Limites financeiros</h2>
        <Card>
          <CardHeader>
            <CardDescription>
              Padrão: serviços pagos desligados e orçamento zero. Cada chamada
              paga reserva o custo antes de executar e é conciliada depois; sem
              orçamento suficiente, é bloqueada. Nada é contratado, recarregado
              ou trocado de plano automaticamente.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FormOrcamento valor={d.orcamento} />
          </CardContent>
        </Card>
      </section>

      {/* ── Máquina ──────────────────────────────────────── */}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Máquina (leitura pontual)</h2>
        <p className="text-xs">
          GPU:{" "}
          {m.gpu
            ? `${m.gpu.nome} · VRAM ${m.gpu.vramUsadaMB}/${m.gpu.vramTotalMB} MB · uso ${m.gpu.usoPct}%`
            : ND}{" "}
          · RAM {m.ramUsadaMB}/{m.ramTotalMB} MB · modelo carregado no Ollama:{" "}
          {m.modelosCarregados
            ? m.modelosCarregados.join(", ") || "nenhum"
            : ND}
        </p>
      </section>
    </div>
  );
}
