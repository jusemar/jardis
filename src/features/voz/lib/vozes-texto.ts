// Vozes e dica de vocabulário (puro, testável). Kokoro nomeia as vozes por idioma + gênero:
// 1ª letra = idioma ("p" = português do Brasil), 2ª = gênero ("f" feminina, "m" masculina).
// Só vozes pt-BR são oferecidas: as de outros idiomas leriam português com sotaque/pronúncia errados.

export type VozLocal = {
  id: string;
  nome: string;
  genero: "feminina" | "masculina";
  idioma: "pt-BR";
};

export function vozDoArquivo(arquivo: string): VozLocal | null {
  const m = /^(p)([fm])_([a-z]+)\.pt$/.exec(arquivo);
  if (!m) return null;
  return {
    id: `${m[1]}${m[2]}_${m[3]}`,
    nome: m[3][0].toUpperCase() + m[3].slice(1),
    genero: m[2] === "f" ? "feminina" : "masculina",
    idioma: "pt-BR",
  };
}

/** Termos comerciais frequentes nas conversas do proprietário (medido: 63% → 99% dos termos-chave). */
const TERMOS = [
  "fornecedores",
  "fornecedor",
  "cotação",
  "pedido mínimo",
  "clientes",
];
const LIMITE = 200; // limite de caracteres da dica no backend Faster-Whisper do OpenJarvis

/**
 * Dica de vocabulário para a transcrição: o nome do Jardis, os nomes das empresas que o usuário PODE
 * ver e termos comerciais. É só um viés de decodificação do Whisper — o texto transcrito não é
 * substituído depois (sem trocas de palavras às cegas).
 */
export function dicaDeVocabulario(nomesContextos: string[]): string {
  const partes = ["Jardis"];
  const add = (p: string) => {
    const t = p.replace(/[,\n]/g, " ").trim();
    if (!t || partes.includes(t)) return;
    if ([...partes, t].join(", ").length > LIMITE) return;
    partes.push(t);
  };
  for (const n of nomesContextos) add(n);
  for (const t of TERMOS) add(t);
  return partes.join(", ");
}
