"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { VozLocal } from "@/features/voz/lib/vozes-texto";

import {
  previaVozAcao,
  restaurarConfiguracaoAcao,
  salvarConfiguracaoAcao,
} from "../actions/configuracoes.actions";
import type { ConfigVoz } from "../constants/configuracoes";

// Configurações → Voz: escolher entre as vozes pt-BR INSTALADAS no Kokoro local, ouvir uma prévia,
// ajustar a velocidade e salvar. A preferência fica no núcleo (servidor) e vale para Admin e Home.
export function ConfigVozForm({
  vozes,
  valor,
}: {
  vozes: VozLocal[];
  valor: ConfigVoz;
}) {
  const [vozId, setVozId] = useState(valor.vozId);
  const [velocidade, setVelocidade] = useState(valor.velocidade);
  const [aviso, setAviso] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const audio = useRef<HTMLAudioElement | null>(null);
  const router = useRouter();

  const previa = () =>
    iniciar(async () => {
      setAviso(null);
      const r = await previaVozAcao(vozId, velocidade);
      if (!r.ok) return setAviso(r.erro);
      audio.current?.pause();
      audio.current = new Audio(`data:audio/wav;base64,${r.wav}`);
      await audio.current
        .play()
        .catch(() => setAviso("Não foi possível tocar a prévia."));
    });
  const salvar = () =>
    iniciar(async () => {
      const r = await salvarConfiguracaoAcao("voz", { vozId, velocidade });
      setAviso(r.ok ? (r.mensagem ?? "Salvo.") : r.erro);
      if (r.ok) router.refresh();
    });
  const restaurar = () =>
    iniciar(async () => {
      const r = await restaurarConfiguracaoAcao("voz");
      if (r.ok) {
        setVozId("pf_dora");
        setVelocidade(1);
        router.refresh();
      }
      setAviso(r.ok ? (r.mensagem ?? "Restaurado.") : r.erro);
    });

  if (!vozes.length)
    return (
      <p className="text-muted-foreground text-sm">
        Nenhuma voz pt-BR encontrada no Kokoro local. A voz padrão do executor
        continua em uso.
      </p>
    );

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Voz</legend>
        {vozes.map((v) => (
          <label key={v.id} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="voz"
              value={v.id}
              checked={vozId === v.id}
              onChange={() => setVozId(v.id)}
            />
            {v.nome} — {v.genero}, português do Brasil{" "}
            <span className="text-muted-foreground text-xs">
              ({v.id}
              {v.id === "pf_dora" ? ", padrão aprovado" : ""})
            </span>
          </label>
        ))}
      </fieldset>
      <div className="max-w-sm space-y-1">
        <Label htmlFor="velocidade">
          Velocidade:{" "}
          {velocidade.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}×
        </Label>
        <input
          id="velocidade"
          type="range"
          min={0.7}
          max={1.4}
          step={0.05}
          value={velocidade}
          onChange={(e) => setVelocidade(Number(e.target.value))}
          className="w-full"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={pendente}
          onClick={previa}
        >
          Ouvir prévia
        </Button>
        <Button size="sm" disabled={pendente} onClick={salvar}>
          Salvar
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pendente}
          onClick={restaurar}
        >
          Restaurar padrão (Dora, 1,00×)
        </Button>
        {aviso && (
          <span role="status" className="text-muted-foreground text-xs">
            {aviso}
          </span>
        )}
      </div>
    </div>
  );
}
