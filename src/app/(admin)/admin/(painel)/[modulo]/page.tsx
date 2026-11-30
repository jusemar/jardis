import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ModuloPlanejado } from "@/features/administracao/components/modulo-planejado";
import { buscarModuloAdmin } from "@/features/administracao/constants/navegacao";

type Props = { params: Promise<{ modulo: string }> };

// Só existem as rotas listadas em MODULOS_ADMIN; qualquer outra → 404 (notFound abaixo).

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const modulo = buscarModuloAdmin((await params).modulo);
  return { title: modulo?.rotulo ?? "Módulo" };
}

// Rotas /admin/<modulo>.
export default async function PaginaModulo({ params }: Props) {
  const { modulo: slug } = await params;
  const modulo = slug ? buscarModuloAdmin(slug) : undefined;
  if (!modulo) notFound();
  return <ModuloPlanejado modulo={modulo} />;
}
