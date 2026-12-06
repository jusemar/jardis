"use client";

import { Mic, MicOff, PhoneOff, Volume2, VolumeX } from "lucide-react";

import type { useSessaoVoz } from "../hooks/use-sessao-voz";

export function ControlesVoz({
  voz,
}: {
  voz: ReturnType<typeof useSessaoVoz>;
}) {
  if (!voz.ativa) return null;
  return (
    <div className="controles-voz" role="group" aria-label="Sessão de voz">
      <button
        type="button"
        aria-pressed={voz.muda}
        aria-label={voz.muda ? "Reativar microfone" : "Silenciar microfone"}
        onClick={voz.alternarMic}
      >
        {voz.muda ? <MicOff /> : <Mic />}
        {voz.muda ? "Reativar mic." : "Silenciar"}
      </button>
      <button
        type="button"
        aria-pressed={voz.som}
        aria-label={
          voz.som ? "Desativar reprodução sonora" : "Ativar reprodução sonora"
        }
        onClick={voz.alternarSom}
      >
        {voz.som ? <Volume2 /> : <VolumeX />}
        {voz.som ? "Som ligado" : "Som desligado"}
      </button>
      <button type="button" onClick={voz.encerrar}>
        <PhoneOff /> Encerrar voz
      </button>
    </div>
  );
}
