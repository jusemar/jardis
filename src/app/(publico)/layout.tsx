import "@/features/home/styles/home.css";

import type { Metadata, Viewport } from "next";

import { MARCA } from "@/constants/marca";

// Layout raiz da área PÚBLICA. É um layout raiz separado do painel
// administrativo: os estilos globais do protótipo não vazam para o /admin.
export const metadata: Metadata = {
  title: `${MARCA} — Inteligência empresarial`,
  icons: { icon: "data:," },
  description:
    "Explore uma central de inteligência empresarial e acompanhe seis agentes especializados em uma demonstração interativa.",
};

export const viewport: Viewport = {
  themeColor: "#090f16",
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
