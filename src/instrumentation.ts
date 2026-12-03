// Ganchos de inicialização do servidor Next.js (só no runtime Node.js).
// Etapa 11: liga o laço do conhecimento (Obsidian ⇄ PostgreSQL) no processo do servidor.
// O import fica DENTRO do bloco condicional para o Next.js eliminá-lo da compilação do runtime edge.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { iniciarConhecimentoNoServidor } =
      await import("./instrumentation-node");
    iniciarConhecimentoNoServidor();
  }
}
