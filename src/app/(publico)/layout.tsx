import "@/features/home/styles/conversa.css";

import type { Metadata, Viewport } from "next";

import { MARCA } from "@/constants/marca";

// Layout raiz da área PÚBLICA. É um layout raiz separado do painel
// administrativo: os estilos globais do protótipo não vazam para o /admin.
export const metadata: Metadata = {
  title: `${MARCA} — Conversa`,
  icons: { icon: "data:," },
  description: "Converse com o Jardis por voz ou texto.",
};

export const viewport: Viewport = {
  themeColor: "#080908",
  width: "device-width",
  initialScale: 1,
};

export default function LayoutPublico({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
