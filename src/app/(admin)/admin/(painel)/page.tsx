import type { Metadata } from "next";

import { VisaoGeral } from "@/features/administracao/components/visao-geral";

export const metadata: Metadata = { title: "Visão geral" };

// Rota /admin.
export default function PaginaAdmin() {
  return <VisaoGeral />;
}
