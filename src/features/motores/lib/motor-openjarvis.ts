import "server-only";

import { criarMotorCompativelOpenAI } from "./cliente-compativel-openai";

export { limparResposta } from "./cliente-compativel-openai";

// Adaptador do OpenJarvis: fala com o EXECUTOR do Jardis (home própria, agente "simple",
// sem ferramentas, sem memória, sem traces) pela API compatível com OpenAI. Só o servidor chama.
// Com "stream: true" e o agente "simple", o OpenJarvis usa o caminho nativo de streaming
// direto do motor (tokens chegam conforme são gerados, sem executar ferramentas).
// Local, gratuito e modelo ATIVO do Jardis (qwen3.5:2b no Ollama).
function urlBase() {
  const url =
    process.env.JARDIS_MOTOR_OPENJARVIS_URL ?? "http://127.0.0.1:8740";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url))
    throw new Error("Motor fora do localhost recusado.");
  return url;
}

export const motorOpenJarvis = criarMotorCompativelOpenAI({
  id: "openjarvis",
  nome: "OpenJarvis (executor do Jardis)",
  provedor: "openjarvis",
  // Padrão: qwen3.5:2b. Outro modelo LOCAL do Ollama só por configuração do servidor (avaliação do 4B);
  // o executor OpenJarvis repassa o modelo pedido ao Ollama.
  modelo: process.env.JARDIS_MODELO_MOTOR ?? "qwen3.5:2b",
  local: true,
  pago: false,
  capacidades: ["conversar", "fluxo"],
  urlBase,
  caminhoSaude: "/health",
});
