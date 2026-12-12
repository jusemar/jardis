// Preferências e orientações de comportamento do proprietário (memória, não treinamento): guardadas
// como entidades "aprendizado" com a frase dele, com histórico. Vão ao modelo só as RELEVANTES à
// mensagem atual (palavras em comum), no máximo 3 — nunca a lista inteira.
import { and, eq, inArray, sql } from "drizzle-orm";

import type { TransacaoJardis } from "@/db/connection";
import { entidades, fatos } from "@/db/schema";

import { PALAVRAS_DE_CATEGORIA } from "./recuperar";
import { tokenizar } from "./texto";

// Palavras da própria forma da orientação: não indicam o assunto.
const DA_FORMA = new Set(
  tokenizar(
    "quando eu perguntar pedir falar quiser responda responder apenas somente só sempre nunca jardis você voce me mostre fale de agora em diante a partir prefiro que não faça mais novamente",
  ),
);

export async function preferenciasRelevantes(
  tx: TransacaoJardis,
  texto: string,
  contextos: Array<{ id: string }>,
  maximo = 3,
): Promise<string[]> {
  if (!contextos.length) return [];
  const linhas = await tx
    .select({ valor: fatos.valorTexto })
    .from(fatos)
    .innerJoin(entidades, eq(entidades.id, fatos.entidadeId))
    .where(
      and(
        eq(entidades.tipo, "aprendizado"),
        eq(entidades.situacao, "ativa"),
        eq(fatos.atributo, "orientacao"),
        sql`${fatos.validoAte} is null`,
        inArray(
          entidades.contextoId,
          contextos.map((c) => c.id),
        ),
      ),
    )
    .orderBy(sql`${fatos.validoDe} desc`);
  const msg = new Set(tokenizar(texto));
  return linhas
    .map((l) => ({
      valor: l.valor,
      // Palavra de categoria ("produto") não diz o assunto: não liga a orientação à mensagem.
      comuns: tokenizar(l.valor).filter(
        (t) => !DA_FORMA.has(t) && !PALAVRAS_DE_CATEGORIA.has(t) && msg.has(t),
      ).length,
    }))
    .filter((l) => l.comuns > 0)
    .sort((a, b) => b.comuns - a.comuns)
    .slice(0, maximo)
    .map((l) => l.valor);
}
