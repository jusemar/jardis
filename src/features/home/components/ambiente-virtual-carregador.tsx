"use client";

// Substitui o `lazy(() => import('./Office'))` + <Suspense> do protótipo Vite.
// `ssr: false` porque o ambiente usa WebGL/Three.js, que só existe no navegador.
import dynamic from "next/dynamic";

export const AmbienteVirtual = dynamic(() => import("./ambiente-virtual"), {
  ssr: false,
  loading: () => <p className="shell">Carregando ambiente…</p>,
});
