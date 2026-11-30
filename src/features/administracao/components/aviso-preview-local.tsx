import { TriangleAlert } from "lucide-react";

// Faixa exibida em todas as telas do painel durante a pré-visualização local.
export function AvisoPreviewLocal() {
  return (
    <div
      role="status"
      className="border-warning/30 bg-warning/10 text-foreground flex items-center gap-2 border-b px-4 py-2 pl-16 text-xs md:pl-4"
    >
      <TriangleAlert className="text-warning size-4 shrink-0" />
      Pré-visualização local sem autenticação (somente <code>next dev</code> em
      localhost). Em produção, este painel permanece bloqueado até a
      configuração do Better Auth.
    </div>
  );
}
