import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import type { ModuloAdmin } from "../constants/navegacao";

// Tela padrão de um módulo ainda não desenvolvido. Não exibe nem simula dados.
export function ModuloPlanejado({ modulo }: { modulo: ModuloAdmin }) {
  const Icone = modulo.icone;
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 md:px-8">
      <header className="mb-6 flex items-start gap-3">
        <Icone className="text-primary mt-1 size-6" aria-hidden="true" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {modulo.rotulo}
          </h1>
          <p className="text-muted-foreground text-sm">{modulo.descricao}</p>
        </div>
      </header>
      <Card>
        <CardHeader>
          <Badge variant="aviso">Planejado · não operacional</Badge>
          <CardTitle className="mt-2">Módulo ainda não desenvolvido</CardTitle>
          <CardDescription>
            Esta tela reserva a estrutura do módulo. Nenhum dado é exibido,
            simulado ou gravado.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-muted-foreground text-sm">
          Equivalente na interface do OpenJarvis:{" "}
          <strong>{modulo.equivalenteOpenJarvis}</strong>. A integração com os
          serviços de inteligência depende de etapa autorizada.
        </CardContent>
      </Card>
    </div>
  );
}
