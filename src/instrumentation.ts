// Ganchos de inicialização do servidor Next.js (só no runtime Node.js).
// Etapa 11: liga o laço do conhecimento (Obsidian ⇄ PostgreSQL) no processo do servidor.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.JARDIS_OBSIDIAN === "desligado") return;
  const { iniciarLacoConhecimento } =
    await import("./features/conhecimento/obsidian/laco");
  iniciarLacoConhecimento();
}
