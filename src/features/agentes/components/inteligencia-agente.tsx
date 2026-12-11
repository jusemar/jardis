"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MODELOS_VERIFICADOS } from "@/features/motores/constants/modelos-verificados";
import { salvarAgenteIAAcao } from "@/features/plataforma/actions/configuracoes.actions";
import type { AgenteIA } from "@/features/plataforma/constants/configuracoes";

// Inteligência do agente (só o proprietário altera): modelo e ferramenta de pesquisa INDEPENDENTES.
// Trocar o modelo não muda a identidade, a ficha, o conhecimento ou as permissões do agente.
// onSubmit (não `action`): a `action` do React 19 redefiniria os <select> após salvar.
// Escolher um modelo pago não autoriza gasto: as pendências reais aparecem abaixo do formulário.

const SELECT = "border-input bg-background h-9 rounded-md border px-2 text-sm";

export function FormInteligenciaAgente({
  slug,
  valor,
}: {
  slug: string;
  valor: AgenteIA;
}) {
  const [pendente, iniciar] = useTransition();
  const [aviso, setAviso] = useState<string | null>(null);
  const [provedor, setProvedor] = useState(valor.provedor);
  const [pesquisa, setPesquisa] = useState(valor.pesquisa);
  const [rota, setRota] = useState(valor.rotaPesquisa);
  const router = useRouter();
  const sugestoes = (r: "ollama" | "openai" | "vercel") =>
    MODELOS_VERIFICADOS.flatMap((m) => (m.ids[r] ? [m.ids[r]!] : []));
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        iniciar(async () => {
          const n = Number(String(d.get("limite") ?? "0").replace(",", "."));
          const r = await salvarAgenteIAAcao(slug, {
            provedor: d.get("provedor"),
            modelo: String(d.get("modelo") ?? "").trim(),
            pesquisa: d.get("pesquisa"),
            rotaPesquisa: d.get("rotaPesquisa") ?? valor.rotaPesquisa,
            modeloPesquisa: String(d.get("modeloPesquisa") ?? "").trim(),
            contextoPesquisa:
              d.get("contextoPesquisa") ?? valor.contextoPesquisa,
            alternativa: d.get("alternativa"),
            limitePorTarefaUSD: Number.isFinite(n) && n >= 0 ? n : 0,
          });
          setAviso(r.ok ? (r.mensagem ?? "Salvo.") : r.erro);
          if (r.ok) router.refresh();
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="ia-provedor">Provedor do modelo</Label>
        <select
          id="ia-provedor"
          name="provedor"
          className={SELECT}
          value={provedor}
          onChange={(e) => setProvedor(e.target.value as AgenteIA["provedor"])}
        >
          <option value="ollama">Ollama local (Qwen, gratuito)</option>
          <option value="openai">OpenAI (API direta)</option>
          <option value="vercel">Vercel AI Gateway</option>
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="ia-modelo">Modelo (identificador exato)</Label>
        <Input
          id="ia-modelo"
          name="modelo"
          list={`modelos-${provedor}`}
          defaultValue={valor.modelo}
          maxLength={120}
          placeholder={provedor === "ollama" ? "padrão: qwen3.5:2b" : ""}
        />
        {(["ollama", "openai", "vercel"] as const).map((r) => (
          <datalist key={r} id={`modelos-${r}`}>
            {sugestoes(r).map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        ))}
      </div>
      <div className="space-y-1">
        <Label htmlFor="ia-pesquisa">Ferramenta de pesquisa</Label>
        <select
          id="ia-pesquisa"
          name="pesquisa"
          className={SELECT}
          value={pesquisa}
          onChange={(e) => setPesquisa(e.target.value as AgenteIA["pesquisa"])}
        >
          <option value="central">
            Central do Jardis (SerpApi: Google/Maps/Bing + DuckDuckGo)
          </option>
          <option value="openai_web_search">OpenAI Web Search</option>
        </select>
      </div>
      {pesquisa === "openai_web_search" && (
        <>
          <div className="space-y-1">
            <Label htmlFor="ia-rota">Rota da OpenAI Web Search</Label>
            <select
              id="ia-rota"
              name="rotaPesquisa"
              className={SELECT}
              value={rota}
              onChange={(e) =>
                setRota(e.target.value as AgenteIA["rotaPesquisa"])
              }
            >
              <option value="openai">OpenAI (API direta)</option>
              <option value="vercel">Vercel AI Gateway (repasse)</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ia-modelo-pesquisa">Modelo da pesquisa</Label>
            <Input
              id="ia-modelo-pesquisa"
              name="modeloPesquisa"
              list={`modelos-${rota}`}
              defaultValue={valor.modeloPesquisa}
              placeholder={
                rota === "vercel"
                  ? "padrão: openai/gpt-6-luna"
                  : "padrão: gpt-6-luna"
              }
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ia-contexto">Abrangência da pesquisa</Label>
            <select
              id="ia-contexto"
              name="contextoPesquisa"
              className={SELECT}
              defaultValue={valor.contextoPesquisa}
            >
              <option value="low">Baixa (menor custo)</option>
              <option value="medium">Média</option>
              <option value="high">Alta (maior custo)</option>
            </select>
          </div>
        </>
      )}
      <div className="space-y-1">
        <Label htmlFor="ia-alternativa">
          Se o modelo escolhido for bloqueado ou falhar
        </Label>
        <select
          id="ia-alternativa"
          name="alternativa"
          className={SELECT}
          defaultValue={valor.alternativa}
        >
          <option value="local">Seguir com o Qwen local (gratuito)</option>
          <option value="nenhuma">Seguir só com a análise do código</option>
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="ia-limite">
          Limite do agente por tarefa (USD; 0 = nada pago)
        </Label>
        <Input
          id="ia-limite"
          name="limite"
          inputMode="decimal"
          defaultValue={String(valor.limitePorTarefaUSD)}
        />
      </div>
      <div className="flex items-center gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pendente}>
          Salvar inteligência do agente
        </Button>
        {aviso && (
          <p role="status" className="text-muted-foreground text-xs">
            {aviso}
          </p>
        )}
      </div>
      <p className="text-muted-foreground text-xs sm:col-span-2">
        A falha ou o bloqueio de um modelo pago nunca vira chamada a outro
        modelo pago. Escolher um modelo não autoriza gasto: valem a autorização
        do provedor, a credencial, o preço com fonte e os limites financeiros.
      </p>
    </form>
  );
}
