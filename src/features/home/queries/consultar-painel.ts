"use server";

import { z } from "zod";

import {
  buscarMensagens,
  listarConversas,
} from "@/features/conversas/queries/conversas.queries";
import { esquemaConsulta } from "@/features/conversas/schemas/mensagem";
import type {
  MensagemConversa,
  ResumoConversa,
} from "@/features/conversas/types/conversa";

import { listarFornecedores } from "./listar-fornecedores";

const escopo = esquemaConsulta.pick({ contexto: true });
const consulta = z.discriminatedUnion("tipo", [
  escopo.extend({ tipo: z.literal("historico") }),
  escopo.extend({ tipo: z.literal("transcricao"), conversaId: z.uuid() }),
  escopo.extend({ tipo: z.literal("fornecedores") }),
]);

type DadosPainel = {
  conversas: ResumoConversa[];
  mensagens: MensagemConversa[];
  fornecedores: Awaited<ReturnType<typeof listarFornecedores>>;
};

/** Apenas estes três painéis chegam ao cliente. Cada consulta de domínio valida sessão, permissão e RLS. */
export async function consultarPainel(
  pedido: z.infer<typeof consulta>,
): Promise<DadosPainel> {
  const p = consulta.parse(pedido);
  const dados: DadosPainel = {
    conversas: [],
    mensagens: [],
    fornecedores: { itens: [], mais: false },
  };
  switch (p.tipo) {
    case "historico":
      dados.conversas = await listarConversas(p.contexto);
      break;
    case "transcricao":
      dados.mensagens = await buscarMensagens(p.contexto, p.conversaId);
      break;
    case "fornecedores":
      dados.fornecedores = await listarFornecedores(p.contexto);
      break;
  }
  return dados;
}
