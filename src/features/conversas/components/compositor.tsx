"use client";

import { ArrowUp, Mic, Square } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

// Campo de mensagem + microfone + botão de interromper.
export function Compositor(props: {
  ocupado: boolean;
  gravando: boolean;
  podeInterromper: boolean;
  aoEnviar: (texto: string) => void;
  aoMicrofone: () => void;
  aoInterromper: () => void;
}) {
  const [texto, setTexto] = useState("");
  function enviar() {
    const t = texto.trim();
    if (!t || props.ocupado) return;
    props.aoEnviar(t);
    setTexto("");
  }
  return (
    <div className="flex items-end gap-2 border-t p-3">
      <Textarea
        aria-label="Mensagem para o Jardis"
        placeholder="Escreva sua mensagem…  (Enter envia · Shift+Enter quebra linha · segure Espaço fora do campo para falar)"
        value={texto}
        maxLength={4000}
        rows={1}
        className="max-h-40 min-h-10 resize-none"
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            enviar();
          }
        }}
      />
      {props.podeInterromper && (
        <Button
          variant="outline"
          size="icon"
          onClick={props.aoInterromper}
          aria-label="Interromper"
        >
          <Square />
        </Button>
      )}
      <Button
        variant={props.gravando ? "default" : "outline"}
        size="icon"
        className={cn(props.gravando && "animate-pulse")}
        onClick={props.aoMicrofone}
        disabled={props.ocupado && !props.gravando}
        aria-pressed={props.gravando}
        aria-label={
          props.gravando ? "Parar e enviar áudio" : "Falar com o Jardis"
        }
      >
        <Mic />
      </Button>
      <Button
        size="icon"
        onClick={enviar}
        disabled={!texto.trim() || props.ocupado}
        aria-label="Enviar mensagem"
      >
        <ArrowUp />
      </Button>
    </div>
  );
}
