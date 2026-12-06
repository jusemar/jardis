import { iniciarExecutorDeAgentes } from "./features/agentes/lib/executor";
import { iniciarLacoConhecimento } from "./features/conhecimento/obsidian/laco";

export function iniciarConhecimentoNoServidor() {
  if (process.env.JARDIS_OBSIDIAN !== "desligado") iniciarLacoConhecimento();
  // Etapa 12.1: executor das tarefas dos agentes (fila no PostgreSQL), no mesmo processo.
  iniciarExecutorDeAgentes();
}
