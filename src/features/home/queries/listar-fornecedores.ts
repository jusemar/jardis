import "server-only";

import { and, asc, eq, inArray } from "drizzle-orm";

import { comEscopo } from "@/db/connection";
import { entidades } from "@/db/schema";
import {
  escopoBanco,
  exigirEscopoConversa,
} from "@/features/contextos/lib/exigir-escopo-conversa";
import { esquemaConsulta } from "@/features/conversas/schemas/mensagem";

export async function listarFornecedores(contexto: string) {
  const { contexto: slug } = esquemaConsulta.parse({ contexto });
  const escopo = await exigirEscopoConversa(slug, "conhecimento:ler");
  const nomes = new Map(escopo.contextos.map((c) => [c.id, c.nome]));
  const registros = await comEscopo(escopoBanco(escopo), (tx) =>
    tx
      .select({
        id: entidades.id,
        nome: entidades.nome,
        contextoId: entidades.contextoId,
      })
      .from(entidades)
      .where(
        and(
          eq(entidades.tipo, "fornecedor"),
          eq(entidades.situacao, "ativa"),
          inArray(entidades.contextoId, [...nomes.keys()]),
        ),
      )
      .orderBy(asc(entidades.nome), asc(entidades.id))
      .limit(51),
  );
  return {
    itens: registros.slice(0, 50).map((r) => ({
      id: r.id,
      nome: r.nome,
      contexto: nomes.get(r.contextoId)!,
    })),
    mais: registros.length > 50,
  };
}
