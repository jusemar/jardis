"use server";

import { asc, desc, eq, sql } from "drizzle-orm";

import { comEscopo, obterBanco } from "@/db/connection";
import { conversas, mensagens } from "@/db/schema";
import { exigirContexto } from "@/features/contextos/lib/exigir-contexto";
import { obterMotorPadrao } from "@/features/motores/lib/registro-motores";
import { saudeVoz } from "@/features/voz/lib/servico-voz";

import { mapearMensagem } from "../lib/mapear";
import { esquemaConsulta } from "../schemas/mensagem";
import type {
  EstadoServicos,
  MensagemConversa,
  ResumoConversa,
} from "../types/conversa";

/** Conversas do usuário no contexto (o RLS garante: só as dele, só deste contexto). */
export async function listarConversas(
  contexto: string,
): Promise<ResumoConversa[]> {
  const { contexto: slug } = esquemaConsulta.parse({ contexto });
  const acesso = await exigirContexto(slug, "conversas:historico");
  const linhas = await comEscopo(
    { usuarioId: acesso.usuarioId, contextoId: acesso.contexto.id },
    (tx) =>
      tx
        .select({
          id: conversas.id,
          titulo: conversas.titulo,
          atualizadoEm: conversas.atualizadoEm,
        })
        .from(conversas)
        .orderBy(desc(conversas.atualizadoEm))
        .limit(50),
  );
  return linhas.map((l) => ({
    ...l,
    atualizadoEm: l.atualizadoEm.toISOString(),
  }));
}

/** Mensagens de uma conversa (vazio se a conversa não for visível para o usuário). */
export async function buscarMensagens(
  contexto: string,
  conversaId: string,
): Promise<MensagemConversa[]> {
  const dados = esquemaConsulta.parse({ contexto, conversaId });
  const acesso = await exigirContexto(dados.contexto, "conversas:historico");
  const linhas = await comEscopo(
    { usuarioId: acesso.usuarioId, contextoId: acesso.contexto.id },
    (tx) =>
      tx
        .select()
        .from(mensagens)
        .where(eq(mensagens.conversaId, dados.conversaId!))
        .orderBy(asc(mensagens.criadoEm))
        .limit(500),
  );
  return linhas.map(mapearMensagem);
}

/** Estado real dos serviços (sem dados de contexto). */
export async function consultarEstadoServicos(): Promise<EstadoServicos> {
  const motor = obterMotorPadrao();
  const [saudeMotor, voz, banco] = await Promise.all([
    motor.verificarSaude(),
    saudeVoz(),
    obterBanco()
      .execute(sql`select 1`)
      .then(() => true)
      .catch(() => false),
  ]);
  return {
    motor: { disponivel: saudeMotor.disponivel, nome: motor.nome },
    voz,
    banco: { disponivel: banco },
  };
}
