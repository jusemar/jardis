"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type OpcaoContexto = {
  slug: string;
  nome: string;
  tipo: "pessoal" | "empresa" | "geral";
  ficticio: boolean;
};

// Só lista os contextos em que o usuário tem vínculo (vindos do servidor) e, para quem tem
// autorização transversal explícita, a conversa "Geral" (todas as empresas no mesmo chat).
export function SeletorContexto({
  contextos,
  valor,
  aoMudar,
  desabilitado,
}: {
  contextos: OpcaoContexto[];
  valor: string;
  aoMudar: (slug: string) => void;
  desabilitado: boolean;
}) {
  return (
    <Select value={valor} onValueChange={aoMudar} disabled={desabilitado}>
      <SelectTrigger aria-label="Contexto da conversa" className="min-w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {contextos.map((c) => (
          <SelectItem key={c.slug} value={c.slug}>
            {c.nome}
            {c.ficticio ? " · demonstração" : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
