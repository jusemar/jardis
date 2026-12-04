import "server-only";

import { ErroMotor } from "../types/motor";
import { criarMotorCompativelOpenAI } from "./cliente-compativel-openai";
import { bloqueioExterno, lerConfigIA } from "./politica-ia";

// Adaptador da OpenAI via API (PREPARADO, NÃO ATIVO). Credencial própria do Jardis, só no ambiente do
// servidor (JARDIS_OPENAI_API_KEY, fora do Git; nunca copiada de outro projeto). O portão recusa
// qualquer envio sem autorização explícita, credencial, modelo configurado e limite disponível.
// Os pedidos devem passar antes por prepararEnvioExterno (envio mínimo) e registrar o consumo.
export function criarMotorOpenAI(
  estadoConsumo: () => {
    gastoHojeUSD: number;
    gastoMesUSD: number;
  },
) {
  const config = () => lerConfigIA();
  return criarMotorCompativelOpenAI({
    id: "openai",
    nome: "OpenAI (API)",
    provedor: "openai",
    modelo: process.env.JARDIS_OPENAI_MODELO ?? "",
    local: false,
    pago: true,
    capacidades: [
      "conversar",
      "fluxo",
      "estruturado",
      "extrair",
      "interpretar",
      "planejar",
    ],
    urlBase: () => "https://api.openai.com",
    cabecalhos: () => ({
      Authorization: `Bearer ${process.env.JARDIS_OPENAI_API_KEY ?? ""}`,
    }),
    autorizar: () => {
      // Dados "geral": o chamador classifica o pedido real antes (classificarDados).
      const b = bloqueioExterno({ dados: "geral" }, config(), estadoConsumo());
      if (b) throw new ErroMotor(b.codigo, `OpenAI bloqueada: ${b.motivo}.`);
    },
    caminhoSaude: "/v1/models",
  });
}
