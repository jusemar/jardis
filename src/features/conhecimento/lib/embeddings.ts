// Busca semântica (pgvector) — FUNDAÇÃO PREPARADA, DESLIGADA por padrão.
// Exige um modelo de embeddings local de 768 dimensões (recomendado: granite-embedding:278m multilíngue, ver
// docs/MEMORIA-E-APRENDIZADO.md §20.3),
// que NÃO está instalado: baixá-lo depende de autorização do proprietário (AGENTS.md, regra 10).
// Para ligar depois da autorização: JARDIS_MODELO_EMBEDDINGS=<modelo> (na CPU, para não expulsar o modelo de conversa) e reindexar.
export const DIMENSOES_EMBEDDING = 768;

export type GeradorEmbedding = (
  texto: string,
) => Promise<{ vetor: number[]; modelo: string } | null>;

let geradorDeTeste: GeradorEmbedding | null = null;

/** Só para testes automatizados: injeta um gerador determinístico (sem modelo). */
export function definirGeradorEmbeddingParaTestes(g: GeradorEmbedding | null) {
  geradorDeTeste = g;
}

export function embeddingsAtivos() {
  return !!geradorDeTeste || !!process.env.JARDIS_MODELO_EMBEDDINGS;
}

export async function gerarEmbedding(
  texto: string,
): Promise<{ vetor: number[]; modelo: string } | null> {
  if (geradorDeTeste) return geradorDeTeste(texto);
  const modelo = process.env.JARDIS_MODELO_EMBEDDINGS;
  if (!modelo) return null;
  const url = process.env.JARDIS_OLLAMA_URL ?? "http://127.0.0.1:11434";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) return null;
  try {
    const r = await fetch(`${url}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: modelo, input: texto.slice(0, 4000) }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return null;
    const d = (await r.json()) as { embeddings?: number[][] };
    const vetor = d.embeddings?.[0];
    return vetor?.length === DIMENSOES_EMBEDDING ? { vetor, modelo } : null;
  } catch {
    return null; // sem embeddings, a recuperação segue só lexical (BM25 + tsvector + entidades)
  }
}
