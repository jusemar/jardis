// Leitura de valores digitados pelo proprietário (correções no Obsidian), com validação por tipo.
import type { ValorFato } from "@/db/tables/conhecimento";

import { ATRIBUTOS } from "../constants/tipos";
import { contemCredencial } from "./segredos";
import { normalizar, numerosNoTexto } from "./texto";

function numero(texto: string): number | null {
  const n = numerosNoTexto(texto.replace(/R\$\s*/gi, ""));
  return n.length === 1 ? n[0] : n.length > 1 ? n[0] : null;
}

/** Converte o texto de uma linha "Rótulo: valor" no valor tipado do atributo. Nulo = inválido. */
export function lerValorDigitado(
  atributo: string,
  texto: string,
): ValorFato | null {
  const t = texto.trim();
  if (!t || t.length > 300 || contemCredencial(t)) return null;
  const tipo = ATRIBUTOS[atributo]?.tipo ?? "texto";
  switch (tipo) {
    case "dinheiro": {
      const v = numero(t);
      return v !== null && v > 0 && v < 10_000_000
        ? { tipo, valor: Math.round(v * 100) / 100, moeda: "BRL" }
        : null;
    }
    case "quantidade": {
      const v = numero(t);
      return v !== null && Number.isInteger(v) && v > 0
        ? { tipo, valor: v, unidade: "unidades" }
        : null;
    }
    case "prazo": {
      const v = numero(t);
      if (v === null || !Number.isInteger(v) || v < 0 || v > 365) return null;
      return {
        tipo,
        valor: v,
        unidade: /\buteis\b/.test(normalizar(t)) ? "dias_uteis" : "dias",
      };
    }
    case "email":
      return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t)
        ? { tipo, valor: t.toLowerCase() }
        : null;
    case "telefone":
      return t.replace(/\D/g, "").length >= 8 ? { tipo, valor: t } : null;
    default:
      return { tipo: "texto", valor: t.slice(0, 200) };
  }
}
