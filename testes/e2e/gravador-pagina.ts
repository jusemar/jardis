// Página mínima do teste gravador.e2e.ts: monta o hook REAL de captura, sem login e sem servidor do Jardis.
import { createElement } from "react";
import { createRoot } from "react-dom/client";

import { useGravador } from "@/features/conversas/hooks/use-gravador";
import { fraseIncompleta } from "@/features/conversas/lib/deteccao-fala";

type Evento = { t: number; tipo: string; texto?: string };
const w = window as unknown as {
  eventos: Evento[];
  inicio: number;
  transcrever: (base64: string) => Promise<string>;
};
w.eventos = [];
const anotar = (tipo: string, texto?: string) =>
  w.eventos.push({ t: (performance.now() - w.inicio) / 1000, tipo, texto });

async function transcrever(audio: Blob) {
  let s = "";
  for (const b of new Uint8Array(await audio.arrayBuffer()))
    s += String.fromCharCode(b);
  return w.transcrever(btoa(s));
}

function Pagina() {
  const g = useGravador({
    aoFala: async (a) => anotar("envio", await transcrever(a)),
    aoPausa: async (a, { esperaEsgotada }) => {
      const texto = await transcrever(a);
      anotar("pausa", texto);
      return !esperaEsgotada && fraseIncompleta(texto)
        ? null
        : () => anotar("envio", texto);
    },
    aoSilencio: () => anotar("silencio"),
    aoErro: (m) => anotar("erro", m),
  });
  return createElement(
    "button",
    {
      onClick: () => {
        if (g.gravando) return g.encerrar();
        w.inicio = performance.now();
        void g.iniciar("automatico", 2000);
      },
    },
    g.estado,
  );
}
createRoot(document.getElementById("raiz")!).render(createElement(Pagina));
