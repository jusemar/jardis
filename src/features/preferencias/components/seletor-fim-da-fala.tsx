"use client";

// Configuração "Fim da fala": quanto silêncio o Jardis espera antes de responder.
// Salva no servidor (preferência do usuário, vale em qualquer navegador).
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { salvarPreferenciaFimDaFala } from "../actions/salvar-fim-da-fala";
import {
  LIMITES_PERSONALIZADO,
  type ModoFimDaFala,
  MODOS_FIM_DA_FALA,
  ROTULOS_MODO,
} from "../constants/fim-da-fala";
import {
  formatarSegundos,
  type PreferenciaFimDaFala,
} from "../lib/fim-da-fala";

export function SeletorFimDaFala({
  valor,
  aoMudar,
  desabilitado,
}: {
  valor: PreferenciaFimDaFala;
  aoMudar: (p: PreferenciaFimDaFala) => void;
  desabilitado?: boolean;
}) {
  const salvar = useMutation({ mutationFn: salvarPreferenciaFimDaFala });
  // Valor do controle deslizante enquanto o usuário arrasta (salva ao soltar).
  const [arrasto, setArrasto] = useState(
    valor.silencioPersonalizadoMs ?? LIMITES_PERSONALIZADO.padraoMs,
  );
  useEffect(
    () =>
      setArrasto(
        valor.silencioPersonalizadoMs ?? LIMITES_PERSONALIZADO.padraoMs,
      ),
    [valor.silencioPersonalizadoMs],
  );

  function aplicar(nova: PreferenciaFimDaFala) {
    aoMudar(nova);
    salvar.mutate(nova);
  }

  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
      <span
        id="rotulo-fim-da-fala"
        title="Quanto silêncio o Jardis espera para entender que você terminou de falar"
      >
        Fim da fala
      </span>
      <Select
        value={valor.modo}
        disabled={desabilitado}
        onValueChange={(modo) =>
          aplicar({
            modo: modo as ModoFimDaFala,
            silencioPersonalizadoMs: modo === "personalizado" ? arrasto : null,
          })
        }
      >
        <SelectTrigger
          aria-labelledby="rotulo-fim-da-fala"
          aria-label="Fim da fala"
          className="h-8 min-w-36 text-xs"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MODOS_FIM_DA_FALA.map((m) => (
            <SelectItem key={m} value={m}>
              {ROTULOS_MODO[m]}
              {m === "pausado" ? " · padrão" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {valor.modo === "personalizado" && (
        <label className="flex items-center gap-2">
          <input
            type="range"
            aria-label="Silêncio personalizado em segundos"
            min={LIMITES_PERSONALIZADO.minimoMs}
            max={LIMITES_PERSONALIZADO.maximoMs}
            step={LIMITES_PERSONALIZADO.passoMs}
            value={arrasto}
            disabled={desabilitado}
            className="w-28 accent-[var(--primary)]"
            onChange={(e) => setArrasto(Number(e.target.value))}
            onPointerUp={() =>
              aplicar({
                modo: "personalizado",
                silencioPersonalizadoMs: arrasto,
              })
            }
            onKeyUp={() =>
              aplicar({
                modo: "personalizado",
                silencioPersonalizadoMs: arrasto,
              })
            }
          />
          <span className="w-10 tabular-nums" aria-live="polite">
            {formatarSegundos(arrasto)}
          </span>
        </label>
      )}
      {salvar.isError && (
        <span className="text-destructive">não foi possível salvar</span>
      )}
    </div>
  );
}
