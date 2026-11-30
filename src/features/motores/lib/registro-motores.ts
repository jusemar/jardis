import "server-only";

import type { MotorInteligencia } from "../types/motor";
import { motorOpenJarvis } from "./motor-openjarvis";

// Registro de motores. Para incluir outro motor: implementar MotorInteligencia e registrar aqui.
// A escolha por contexto/tarefa/custo (roteador) fica para etapa futura.
const MOTORES: Record<string, MotorInteligencia> = {
  [motorOpenJarvis.id]: motorOpenJarvis,
};

export function obterMotorPadrao(): MotorInteligencia {
  return MOTORES.openjarvis;
}
