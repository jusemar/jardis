"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import {
  removerCredencialAcao,
  removerPrecoAcao,
  restaurarConfiguracaoAcao,
  type ResultadoAcao,
  salvarConfiguracaoAcao,
  salvarCredencialAcao,
  salvarPrecoAcao,
  sincronizarGatewayAcao,
  sincronizarSerpApiAcao,
} from "../actions/configuracoes.actions";
import type {
  ConfigIA,
  ConfigPesquisa,
  Orcamento,
} from "../constants/configuracoes";

// Formulários das Configurações (cliente). Toda validação real acontece no servidor (ações + RLS);
// o navegador nunca recebe credenciais — só a máscara.

const CLASSE_SELECT =
  "border-input bg-background h-9 rounded-md border px-2 text-sm";

/**
 * Formulários de CONFIGURAÇÃO usam onSubmit (não `action`): no React 19 a `action` de formulário
 * redefine os campos não controlados após o envio, e o <select> voltava à 1ª opção (ex.: "Ollama"),
 * embora o valor salvo fosse outro — e um novo envio gravaria o valor errado.
 */
function aoEnviar(fn: (d: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    fn(new FormData(e.currentTarget));
  };
}

function useAcao() {
  const [pendente, iniciar] = useTransition();
  const [aviso, setAviso] = useState<ResultadoAcao | null>(null);
  const router = useRouter();
  const executar = (fn: () => Promise<ResultadoAcao>) =>
    iniciar(async () => {
      const r = await fn();
      setAviso(r);
      if (r.ok) router.refresh();
    });
  const mensagem = aviso && (
    <p
      role="status"
      className={`text-xs ${aviso.ok ? "text-muted-foreground" : "text-destructive"}`}
    >
      {aviso.ok ? aviso.mensagem : aviso.erro}
    </p>
  );
  return { pendente, executar, mensagem };
}

export function FormCredencial({
  provedor,
  mascara,
  ajuda,
}: {
  provedor: string;
  mascara: string | null;
  ajuda?: string;
}) {
  const { pendente, executar, mensagem } = useAcao();
  return (
    <form
      className="space-y-2"
      action={(dados) => {
        executar(() => salvarCredencialAcao(provedor, dados));
      }}
    >
      <Label htmlFor={`cred-${provedor}`}>
        Credencial {mascara ? `(atual: ${mascara})` : "(não configurada)"}
      </Label>
      <div className="flex gap-2">
        <Input
          id={`cred-${provedor}`}
          name="credencial"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={mascara ? "Substituir credencial" : "Colar a chave aqui"}
          required
          minLength={8}
          maxLength={400}
        />
        <Button type="submit" size="sm" disabled={pendente}>
          Salvar
        </Button>
        {mascara && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pendente}
            onClick={() => executar(() => removerCredencialAcao(provedor))}
          >
            Remover
          </Button>
        )}
      </div>
      {ajuda && <p className="text-muted-foreground text-xs">{ajuda}</p>}
      {mensagem}
    </form>
  );
}

export function BotaoSincronizarGateway() {
  const { pendente, executar, mensagem } = useAcao();
  return (
    <div className="space-y-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pendente}
        onClick={() => executar(sincronizarGatewayAcao)}
      >
        {pendente ? "Atualizando…" : "Atualizar saldo e custos"}
      </Button>
      {mensagem}
    </div>
  );
}

export function BotaoSincronizarSerpApi() {
  const { pendente, executar, mensagem } = useAcao();
  return (
    <div className="space-y-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pendente}
        onClick={() => executar(sincronizarSerpApiAcao)}
      >
        {pendente ? "Atualizando…" : "Atualizar saldo"}
      </Button>
      {mensagem}
    </div>
  );
}

function numeroOuZero(v: FormDataEntryValue | null) {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function FormOrcamento({ valor }: { valor: Orcamento }) {
  const { pendente, executar, mensagem } = useAcao();
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={aoEnviar((d) =>
        executar(() =>
          salvarConfiguracaoAcao("orcamento", {
            servicosPagos: d.get("servicosPagos") === "on",
            limiteDiarioUSD: numeroOuZero(d.get("limiteDiarioUSD")),
            limiteMensalUSD: numeroOuZero(d.get("limiteMensalUSD")),
            limitePorSolicitacaoUSD: numeroOuZero(
              d.get("limitePorSolicitacaoUSD"),
            ),
            limitePorTarefaUSD: numeroOuZero(d.get("limitePorTarefaUSD")),
          }),
        ),
      )}
    >
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          name="servicosPagos"
          defaultChecked={valor.servicosPagos}
        />
        Permitir serviços pagos (chave geral; desligada = nenhum gasto)
      </label>
      {(
        [
          ["limitePorSolicitacaoUSD", "Limite por solicitação (USD)"],
          ["limitePorTarefaUSD", "Limite por tarefa de agente, somado (USD)"],
          ["limiteDiarioUSD", "Limite diário (USD)"],
          ["limiteMensalUSD", "Limite mensal (USD)"],
        ] as const
      ).map(([nome, rotulo]) => (
        <div key={nome} className="space-y-1">
          <Label htmlFor={nome}>{rotulo}</Label>
          <Input
            id={nome}
            name={nome}
            inputMode="decimal"
            defaultValue={String(valor[nome])}
          />
        </div>
      ))}
      <div className="flex items-center gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pendente}>
          Salvar limites
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pendente}
          onClick={() => executar(() => restaurarConfiguracaoAcao("orcamento"))}
        >
          Restaurar padrão (tudo zero)
        </Button>
        {mensagem}
      </div>
    </form>
  );
}

export function FormPesquisa({ valor }: { valor: ConfigPesquisa }) {
  const { pendente, executar, mensagem } = useAcao();
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={aoEnviar((d) => {
        const limite = String(d.get("limiteMensalAutorizado") ?? "").trim();
        executar(() =>
          salvarConfiguracaoAcao("pesquisa", {
            serpapiAtiva: d.get("serpapiAtiva") === "on",
            mecanismoPreferido: d.get("mecanismoPreferido"),
            limiteMensalAutorizado: limite
              ? Math.floor(numeroOuZero(limite))
              : null,
            duckduckgoAutomatico: d.get("duckduckgoAutomatico") === "on",
            cacheHoras: Math.min(
              168,
              Math.floor(numeroOuZero(d.get("cacheHoras"))),
            ),
            consultasPorTarefa: Math.min(
              10,
              Math.max(
                1,
                Math.floor(numeroOuZero(d.get("consultasPorTarefa"))),
              ),
            ),
          }),
        );
      })}
    >
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="serpapiAtiva"
          defaultChecked={valor.serpapiAtiva}
        />
        Usar a SerpApi quando configurada e com franquia
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="duckduckgoAutomatico"
          defaultChecked={valor.duckduckgoAutomatico}
        />
        DuckDuckGo como alternativa gratuita automática
      </label>
      <div className="space-y-1">
        <Label htmlFor="mecanismoPreferido">Mecanismo na SerpApi</Label>
        <select
          id="mecanismoPreferido"
          name="mecanismoPreferido"
          defaultValue={valor.mecanismoPreferido}
          className={CLASSE_SELECT}
        >
          <option value="google">Google (preferencial)</option>
          <option value="bing">Bing</option>
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="limiteMensalAutorizado">
          Máximo de pesquisas SerpApi por mês (vazio = a franquia oficial)
        </Label>
        <Input
          id="limiteMensalAutorizado"
          name="limiteMensalAutorizado"
          inputMode="numeric"
          defaultValue={valor.limiteMensalAutorizado ?? ""}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="cacheHoras">Reaproveitar resultados por (horas)</Label>
        <Input
          id="cacheHoras"
          name="cacheHoras"
          inputMode="numeric"
          defaultValue={String(valor.cacheHoras)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="consultasPorTarefa">
          Máximo de consultas por tarefa de agente (1 a 10)
        </Label>
        <Input
          id="consultasPorTarefa"
          name="consultasPorTarefa"
          inputMode="numeric"
          defaultValue={String(valor.consultasPorTarefa)}
        />
        <p className="text-muted-foreground text-xs">
          O agente usa menos quando a cobertura já foi atendida; nunca mais que
          isso.
        </p>
      </div>
      <div className="flex items-center gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pendente}>
          Salvar pesquisa
        </Button>
        {mensagem}
      </div>
    </form>
  );
}

const ROTULO_DADOS = {
  publico: "Públicos",
  geral: "Gerais (sem dados das empresas)",
  empresarial: "Empresariais",
  pessoal: "Pessoais",
} as const;

export function FormIA({
  valor,
  implementados,
}: {
  valor: ConfigIA;
  implementados: string[];
}) {
  const { pendente, executar, mensagem } = useAcao();
  const externos = ["openai", "vercel", "gemini", "anthropic"] as const;
  const nomes = {
    openai: "OpenAI (direta)",
    vercel: "Vercel AI Gateway",
    gemini: "Gemini",
    anthropic: "Anthropic Claude",
  } as const;
  return (
    <form
      className="space-y-3"
      onSubmit={aoEnviar((d) =>
        executar(() =>
          salvarConfiguracaoAcao("ia", {
            ...valor,
            provedorPadrao: d.get("provedorPadrao"),
            modelos: Object.fromEntries(
              externos.map((p) => [
                p,
                String(d.get(`modelo-${p}`) ?? "").trim(),
              ]),
            ),
            autorizados: Object.fromEntries(
              externos.map((p) => [p, d.get(`autorizado-${p}`) === "on"]),
            ),
            dadosPermitidos: (
              Object.keys(ROTULO_DADOS) as (keyof typeof ROTULO_DADOS)[]
            ).filter((k) => d.get(`dados-${k}`) === "on"),
            alternativaLocal: d.get("alternativaLocal") === "on",
            esforcoRaciocinio: d.get("esforcoRaciocinio"),
          }),
        ),
      )}
    >
      <div className="space-y-1">
        <Label htmlFor="provedorPadrao">Provedor das conversas</Label>
        <select
          id="provedorPadrao"
          name="provedorPadrao"
          defaultValue={valor.provedorPadrao}
          className={CLASSE_SELECT}
        >
          <option value="ollama">Ollama local (padrão, gratuito)</option>
          {externos.map((p) => (
            <option key={p} value={p} disabled={!implementados.includes(p)}>
              {nomes[p]}
              {implementados.includes(p) ? "" : " — adaptador não implementado"}
            </option>
          ))}
        </select>
        <p className="text-muted-foreground text-xs">
          Escolher um provedor pago não autoriza gastos: sem autorização,
          credencial, preço com fonte e orçamento, nada é enviado e o Jardis
          explica o motivo. O modelo local só responde no lugar se você
          autorizar abaixo.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {externos.map((p) => (
          <div key={p} className="space-y-1">
            <Label htmlFor={`modelo-${p}`}>
              Modelo das conversas — {nomes[p]}
            </Label>
            <Input
              id={`modelo-${p}`}
              name={`modelo-${p}`}
              defaultValue={valor.modelos[p]}
              maxLength={120}
              placeholder={
                p === "vercel"
                  ? "criador/modelo (ex.: openai/gpt-6-luna)"
                  : p === "openai"
                    ? "ex.: gpt-6-luna"
                    : ""
              }
            />
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                name={`autorizado-${p}`}
                defaultChecked={valor.autorizados[p]}
              />
              Autorizar o uso
            </label>
          </div>
        ))}
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">
          Dados que podem sair do servidor (sensíveis nunca saem)
        </legend>
        <div className="flex flex-wrap gap-4">
          {(Object.keys(ROTULO_DADOS) as (keyof typeof ROTULO_DADOS)[]).map(
            (k) => (
              <label key={k} className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  name={`dados-${k}`}
                  defaultChecked={valor.dadosPermitidos.includes(k)}
                />
                {ROTULO_DADOS[k]}
              </label>
            ),
          )}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-start gap-2 text-xs">
          <input
            type="checkbox"
            name="alternativaLocal"
            defaultChecked={valor.alternativaLocal}
          />
          Usar o modelo local (Qwen) como alternativa quando o provedor
          selecionado estiver bloqueado (desligado: nenhum outro modelo responde
          no lugar)
        </label>
        <div className="space-y-1">
          <Label htmlFor="esforcoRaciocinio">
            Raciocínio do provedor externo
          </Label>
          <select
            id="esforcoRaciocinio"
            name="esforcoRaciocinio"
            defaultValue={valor.esforcoRaciocinio}
            className={CLASSE_SELECT}
          >
            <option value="minimal">Mínimo</option>
            <option value="low">Baixo (recomendado para conversa)</option>
            <option value="medium">Médio</option>
            <option value="high">Alto</option>
            <option value="padrao">Padrão do modelo (não enviar)</option>
          </select>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pendente}>
          Salvar provedores
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pendente}
          onClick={() => executar(() => restaurarConfiguracaoAcao("ia"))}
        >
          Restaurar padrão (local)
        </Button>
        {mensagem}
      </div>
    </form>
  );
}

export function FormPreco() {
  const { pendente, executar, mensagem } = useAcao();
  return (
    <form
      className="grid gap-2 sm:grid-cols-4"
      action={(d) => {
        const n = (k: string) => {
          const v = String(d.get(k) ?? "").trim();
          return v ? numeroOuZero(v) : null;
        };
        executar(() =>
          salvarPrecoAcao({
            provedor: d.get("provedor"),
            modelo: String(d.get("modelo") ?? "").trim(),
            entradaPorMilhaoUSD: n("entrada"),
            saidaPorMilhaoUSD: n("saida"),
            cacheEntradaPorMilhaoUSD: n("cache"),
            fonte: String(d.get("fonte") ?? "").trim(),
            versao: String(d.get("versao") ?? "").trim(),
            atualizadoEm: String(d.get("atualizadoEm") ?? ""),
            pesquisaPorMilUSD: n("pesquisa"),
            modalidade: d.get("modalidade"),
            validoAte: String(d.get("validoAte") ?? "") || null,
          }),
        );
      }}
    >
      <select name="provedor" className={CLASSE_SELECT} defaultValue="openai">
        <option value="openai">OpenAI</option>
        <option value="vercel">Vercel AI Gateway</option>
        <option value="gemini">Gemini</option>
        <option value="anthropic">Anthropic</option>
      </select>
      <Input name="modelo" placeholder="Modelo (exato)" required />
      <Input
        name="entrada"
        inputMode="decimal"
        placeholder="Entrada USD/1M"
        required
      />
      <Input
        name="saida"
        inputMode="decimal"
        placeholder="Saída USD/1M"
        required
      />
      <Input
        name="cache"
        inputMode="decimal"
        placeholder="Entrada em cache USD/1M (opcional)"
      />
      <Input
        name="fonte"
        type="url"
        placeholder="Fonte oficial (URL)"
        required
        className="sm:col-span-2"
      />
      <Input name="versao" placeholder="Versão da tabela" required />
      <Input name="atualizadoEm" type="date" required />
      <Input
        name="pesquisa"
        inputMode="decimal"
        placeholder="Web search USD/1.000 chamadas (opcional)"
      />
      <select
        name="modalidade"
        className={CLASSE_SELECT}
        defaultValue="consumo_pago"
        aria-label="Modalidade de cobrança"
      >
        <option value="consumo_pago">Consumo pago</option>
        <option value="credito_pre_pago">Crédito pré-pago</option>
        <option value="credito_promocional">Crédito promocional</option>
        <option value="franquia_renovavel">Franquia renovável</option>
        <option value="gratuidade_permanente">Gratuidade permanente</option>
      </select>
      <div className="space-y-0.5">
        <Input name="validoAte" type="date" aria-label="Válido até" />
        <p className="text-muted-foreground text-[11px]">
          Válido até (promoção/crédito; opcional)
        </p>
      </div>
      <div className="flex items-center gap-2 sm:col-span-4">
        <Button type="submit" size="sm" disabled={pendente}>
          Registrar preço
        </Button>
        {mensagem}
      </div>
    </form>
  );
}

export function BotaoRemoverPreco({
  provedor,
  modelo,
}: {
  provedor: string;
  modelo: string;
}) {
  const { pendente, executar, mensagem } = useAcao();
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        className="h-6 px-1.5 text-xs"
        disabled={pendente}
        onClick={() => executar(() => removerPrecoAcao(provedor, modelo))}
      >
        remover
      </Button>
      {mensagem}
    </span>
  );
}
