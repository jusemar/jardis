"use client";

import { useEffect, useRef } from "react";

import type { SinalVisual } from "../contratos";

export function Representacao(sinal: SinalVisual) {
  const elemento = useRef<HTMLCanvasElement>(null);
  const atual = useRef(sinal);
  useEffect(() => {
    atual.current = sinal;
  }, [sinal]);
  useEffect(() => {
    let encerrado = false;
    let desmontar: (() => void) | undefined;
    void import("./esfera-matheus")
      .then(({ montarEsfera }) => {
        if (!encerrado && elemento.current)
          desmontar = montarEsfera(elemento.current, () => atual.current);
      })
      .catch(() => {
        /* A identidade textual permanece disponível sem Canvas. */
      });
    return () => {
      encerrado = true;
      desmontar?.();
    };
  }, []);
  return <canvas className="esfera" ref={elemento} aria-hidden="true" />;
}
