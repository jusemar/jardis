import { iniciarLacoConhecimento } from "./features/conhecimento/obsidian/laco";

export function iniciarConhecimentoNoServidor() {
  if (process.env.JARDIS_OBSIDIAN === "desligado") return;
  iniciarLacoConhecimento();
}
