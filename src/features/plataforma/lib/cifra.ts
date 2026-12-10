// Cifra das credenciais de provedores (AES-256-GCM). PURA (sem ambiente): testável. A chave real vem só do
// ambiente do servidor (JARDIS_COFRE_CHAVE, 32 bytes em hex, gerada por scripts/jardis-configurar-ambiente.sh).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSAO = "v1";

function chaveDe(hex: string) {
  if (!/^[0-9a-f]{64}$/i.test(hex))
    throw new Error("Chave do cofre ausente ou inválida.");
  return Buffer.from(hex, "hex");
}

/** "v1:<iv>:<tag>:<cifrado>" (base64). O provedor entra como dado autenticado: não dá para trocar de lugar. */
export function cifrarCom(chaveHex: string, provedor: string, texto: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chaveDe(chaveHex), iv);
  c.setAAD(Buffer.from(provedor));
  const dados = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return [VERSAO, iv, c.getAuthTag(), dados]
    .map((x) => (typeof x === "string" ? x : x.toString("base64")))
    .join(":");
}

export function decifrarCom(
  chaveHex: string,
  provedor: string,
  pacote: string,
) {
  const [versao, iv, tag, dados] = pacote.split(":");
  if (versao !== VERSAO || !iv || !tag || !dados)
    throw new Error("Credencial cifrada em formato desconhecido.");
  const d = createDecipheriv(
    "aes-256-gcm",
    chaveDe(chaveHex),
    Buffer.from(iv, "base64"),
  );
  d.setAAD(Buffer.from(provedor));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    d.update(Buffer.from(dados, "base64")),
    d.final(),
  ]).toString("utf8");
}

/** Única forma exibida de uma credencial: "••••3f9a" (nunca mais que 4 caracteres finais). */
export function mascarar(texto: string) {
  const t = texto.trim();
  return t.length <= 8 ? "••••" : `••••${t.slice(-4)}`;
}

/** Remove de um texto qualquer ocorrência dos segredos informados (logs, erros, detalhes). */
export function semSegredos(texto: string, segredos: string[]) {
  let s = texto;
  for (const x of segredos)
    if (x && x.length >= 6) s = s.split(x).join("[credencial]");
  return s;
}
