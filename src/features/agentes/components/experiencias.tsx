"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";

import {
  decidirExperienciaAcao,
  registrarCorrecaoAcao,
  registrarExperienciaAcao,
} from "../actions/experiencias.actions";

const CLASSE_SELECT =
  "border-input bg-background h-8 rounded-md border px-2 text-xs";

const OPCOES = [
  ["excluir", "não atende este tipo de pedido"],
  ["fabricante", "é fabricante"],
  ["distribuidor", "é distribuidor"],
  ["atacadista", "é atacadista"],
  ["importador", "é importador"],
  ["varejista", "é varejista (loja)"],
  ["prestador", "é prestador de serviços"],
  ["representante", "é representante comercial"],
] as const;

/** Correção do proprietário sobre uma empresa do resultado (vira proposta; aprovação na ficha). */
export function FormCorrecao({
  tarefaId,
  nome,
  url,
}: {
  tarefaId: string;
  nome: string;
  url: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  if (!aberto)
    return (
      <Button variant="ghost" size="sm" onClick={() => setAberto(true)}>
        Corrigir classificação
      </Button>
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      action={(d) =>
        iniciar(async () => {
          const r = await registrarCorrecaoAcao({
            tarefaId,
            nome,
            url,
            classificacao: String(
              d.get("classificacao"),
            ) as (typeof OPCOES)[number][0],
            observacao: String(d.get("observacao") ?? ""),
          });
          setMsg(r.ok ? r.mensagem : r.erro);
        })
      }
    >
      <select
        name="classificacao"
        className={CLASSE_SELECT}
        defaultValue="excluir"
      >
        {OPCOES.map(([v, r]) => (
          <option key={v} value={v}>
            {nome} {r}
          </option>
        ))}
      </select>
      <input
        name="observacao"
        maxLength={400}
        placeholder="Observação (opcional)"
        className="border-input bg-background h-8 min-w-48 rounded-md border px-2 text-xs"
      />
      <Button type="submit" size="sm" disabled={pendente || !!msg}>
        Registrar correção
      </Button>
      {msg && <span className="text-muted-foreground text-xs">{msg}</span>}
    </form>
  );
}

export function DecisaoExperiencia({
  id,
  estado,
}: {
  id: string;
  estado: string;
}) {
  const [pendente, iniciar] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const decidir = (d: "aprovada" | "rejeitada" | "arquivada") =>
    iniciar(async () => {
      const r = await decidirExperienciaAcao(id, d, "");
      setMsg(r.ok ? r.mensagem : r.erro);
    });
  if (msg) return <span className="text-muted-foreground text-xs">{msg}</span>;
  return (
    <span className="flex gap-1">
      {estado === "proposta" && (
        <>
          <Button
            size="sm"
            disabled={pendente}
            onClick={() => decidir("aprovada")}
          >
            Aprovar
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pendente}
            onClick={() => decidir("rejeitada")}
          >
            Rejeitar
          </Button>
        </>
      )}
      {estado === "aprovada" && (
        <Button
          size="sm"
          variant="outline"
          disabled={pendente}
          onClick={() => decidir("arquivada")}
        >
          Arquivar
        </Button>
      )}
    </span>
  );
}

const TIPOS = [
  ["procedimento", "Procedimento aprovado"],
  ["estrategia", "Estratégia de pesquisa útil"],
  ["falha", "Falha identificada"],
  ["conhecimento", "Conhecimento comprovado"],
  ["exemplo", "Exemplo de boa entrega"],
] as const;

export function FormExperiencia({ agente }: { agente: string }) {
  const [pendente, iniciar] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      action={(d) =>
        iniciar(async () => {
          const r = await registrarExperienciaAcao({
            agente,
            tipo: String(d.get("tipo")) as (typeof TIPOS)[number][0],
            conteudo: String(d.get("conteudo") ?? ""),
          });
          setMsg(r.ok ? r.mensagem : r.erro);
        })
      }
    >
      <select name="tipo" className={CLASSE_SELECT}>
        {TIPOS.map(([v, r]) => (
          <option key={v} value={v}>
            {r}
          </option>
        ))}
      </select>
      <input
        name="conteudo"
        required
        minLength={3}
        maxLength={1000}
        placeholder="Descreva (fica como proposta até a aprovação)"
        className="border-input bg-background h-8 min-w-72 flex-1 rounded-md border px-2 text-xs"
      />
      <Button type="submit" size="sm" disabled={pendente}>
        Registrar
      </Button>
      {msg && <span className="text-muted-foreground text-xs">{msg}</span>}
    </form>
  );
}
