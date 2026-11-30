"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

// Mesmo padrão da Nooo: uma instância por árvore (não compartilha dados entre requisições SSR).
export function ProvedorReactQuery({
  children,
}: {
  children: React.ReactNode;
}) {
  const [cliente] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  return <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
}
