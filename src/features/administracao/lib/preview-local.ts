// Regra pura (sem React, sem Node) usada pelo middleware e pelo layout do painel.
//
// A pré-visualização local permite ver a ESTRUTURA do painel antes de o
// Better Auth estar configurado. Ela só vale quando TODAS as condições abaixo
// são verdadeiras; em qualquer outro caso, o painel fica bloqueado.

const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1"]);

export function hostEhLocal(host: string | null | undefined) {
  if (!host) return false;
  // Remove a porta ("localhost:5720" → "localhost").
  const nome = host.replace(/:\d+$/, "").toLowerCase();
  return HOSTS_LOCAIS.has(nome);
}

export function previewLocalPermitido(entrada: {
  nodeEnv: string | undefined;
  flag: string | undefined;
  host: string | null | undefined;
}) {
  return (
    entrada.nodeEnv === "development" && // nunca em `next build` / `next start`
    entrada.flag === "1" &&
    hostEhLocal(entrada.host)
  );
}
