import {
  CircleAlert,
  Ear,
  Loader2,
  OctagonPause,
  Radio,
  Volume2,
} from "lucide-react";

import { cn } from "@/lib/utils";

import { type EstadoInteracao, ROTULOS_ESTADO } from "../types/interacao";

const ICONES = {
  disponivel: Radio,
  escutando: Ear,
  processando: Loader2,
  respondendo: Volume2,
  interrompido: OctagonPause,
  erro: CircleAlert,
};

// Estado atual da interação, sempre visível (com aria-live para leitores de tela).
export function IndicadorEstado({
  estado,
  detalhe,
  nivel,
}: {
  estado: EstadoInteracao;
  detalhe?: string;
  nivel: number;
}) {
  const Icone = ICONES[estado];
  return (
    <div
      role="status"
      aria-live="polite"
      data-estado={estado}
      className="flex min-w-0 items-center gap-2 text-sm"
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full border transition-colors",
          estado === "escutando" && "border-primary bg-primary/10 text-primary",
          estado === "processando" && "text-primary",
          estado === "respondendo" &&
            "border-primary bg-primary text-primary-foreground",
          estado === "erro" && "border-destructive text-destructive",
          estado === "interrompido" && "text-warning",
        )}
        style={
          estado === "escutando"
            ? {
                boxShadow: `0 0 0 ${2 + nivel * 10}px color-mix(in srgb, var(--primary) 25%, transparent)`,
              }
            : undefined
        }
      >
        <Icone
          className={cn("size-4", estado === "processando" && "animate-spin")}
          aria-hidden="true"
        />
      </span>
      <span className="font-medium">{ROTULOS_ESTADO[estado]}</span>
      {detalhe && (
        <span className="text-muted-foreground truncate">· {detalhe}</span>
      )}
    </div>
  );
}
