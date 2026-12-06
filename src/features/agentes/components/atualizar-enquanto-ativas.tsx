"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Recarrega os dados do servidor a cada 3 s enquanto houver tarefa em andamento (progresso real). */
export function AtualizarEnquantoAtivas({ ativo }: { ativo: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!ativo) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [ativo, router]);
  return null;
}
