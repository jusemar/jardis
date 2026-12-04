import "server-only";

import type { MotorInteligencia } from "../types/motor";
import { motorOpenJarvis } from "./motor-openjarvis";

// Registro de motores. Para incluir outro motor: implementar MotorInteligencia e registrar aqui.
// O Qwen 3.5 2B (OpenJarvis/Ollama, local e gratuito) é o motor ATIVO. A OpenAI está preparada em
// motor-openai.ts e só entra pela política (politica-ia.ts: modo, autorização, dados e limites),
// quando o proprietário autorizar; nesta etapa não é registrada e nenhuma chamada externa acontece.
const MOTORES: Record<string, MotorInteligencia> = {
  [motorOpenJarvis.id]: motorOpenJarvis,
};

export function obterMotorPadrao(): MotorInteligencia {
  return MOTORES.openjarvis;
}

export function motoresRegistrados(): readonly MotorInteligencia[] {
  return Object.values(MOTORES);
}
