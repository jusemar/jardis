"use client";

import { cn } from "@/lib/utils";

import { useEstadoServicos } from "../hooks/use-conversas";

// Estado REAL dos serviços (consultado no servidor a cada 15 s).
export function EstadoServicos() {
  const { data, isError } = useEstadoServicos();
  const itens = [
    { nome: "Motor", ok: data?.motor.disponivel, dica: data?.motor.nome },
    {
      nome: "Voz",
      ok: data?.voz.disponivel,
      dica: "Faster-Whisper + Kokoro (local)",
    },
    { nome: "Banco", ok: data?.banco.disponivel, dica: "PostgreSQL do Jardis" },
  ];
  return (
    <ul
      className="flex flex-wrap gap-3 text-xs"
      aria-label="Estado dos serviços"
    >
      {itens.map(({ nome, ok, dica }) => {
        const estado = isError
          ? "indisponível"
          : ok === undefined
            ? "verificando"
            : ok
              ? "disponível"
              : "indisponível";
        return (
          <li
            key={nome}
            title={dica}
            className="flex items-center gap-1.5"
            data-servico={nome}
            data-estado={estado}
          >
            <span
              className={cn(
                "bg-muted-foreground/40 size-2 rounded-full",
                estado === "disponível" && "bg-emerald-500",
                estado === "indisponível" && "bg-destructive",
              )}
            />
            {nome}: <span className="text-muted-foreground">{estado}</span>
          </li>
        );
      })}
    </ul>
  );
}
