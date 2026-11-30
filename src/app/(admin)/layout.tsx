import "./admin.css";

import type { Metadata } from "next";
import { Geist } from "next/font/google";

import { MARCA } from "@/constants/marca";

// Layout raiz da área ADMINISTRATIVA, separado do layout público.
// Usa Tailwind CSS + shadcn/ui; os estilos do protótipo não chegam aqui.
const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: `Administração · ${MARCA}`,
    template: `%s · Administração ${MARCA}`,
  },
  robots: { index: false, follow: false },
};

export default function LayoutAdmin({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR" className={geist.variable}>
      <body>{children}</body>
    </html>
  );
}
