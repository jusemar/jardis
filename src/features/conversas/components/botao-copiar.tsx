"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { textoParaCopiar } from "../lib/texto-para-copiar";

/** Copia via área de transferência; sem ela (contexto não seguro, permissão negada), usa a seleção. */
async function copiar(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // tenta o caminho alternativo abaixo
  }
  try {
    const area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, texto.length);
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function BotaoCopiar({ conteudo }: { conteudo: string }) {
  const [estado, setEstado] = useState<"livre" | "copiado" | "falhou">("livre");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function aoClicar() {
    const ok = await copiar(textoParaCopiar(conteudo));
    setEstado(ok ? "copiado" : "falhou");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setEstado("livre"), 2000);
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-6 px-1.5"
      onClick={aoClicar}
      aria-label="Copiar resposta"
      title="Copiar resposta"
      data-copiar
    >
      {estado === "copiado" ? (
        <Check className="size-3.5" />
      ) : (
        <Copy className="size-3.5" />
      )}
      <span aria-live="polite">
        {estado === "copiado"
          ? "Copiado"
          : estado === "falhou"
            ? "Não foi possível copiar"
            : "Copiar"}
      </span>
    </Button>
  );
}
