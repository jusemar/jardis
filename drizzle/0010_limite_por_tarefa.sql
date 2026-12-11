-- Inteligência híbrida dos agentes (2026-12-11): teto acumulado por TAREFA na reserva atômica de orçamento
-- e estado oficial do Vercel AI Gateway (saldo informado por GET /v1/credits).
-- Mesma assinatura de jardis_reservar_orcamento (retrocompatível): só acrescenta a conferência por tarefa.
-- limitePorTarefaUSD ausente nas configurações antigas → 0 → nenhuma chamada paga de tarefa.
CREATE OR REPLACE FUNCTION jardis_reservar_orcamento(
  p_tipo text, p_provedor text, p_modelo text, p_valor numeric,
  p_contexto uuid, p_agente text, p_tarefa uuid, p_conversa uuid
) RETURNS TABLE(id uuid, motivo text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg jsonb;
  inicio_dia timestamptz := date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  inicio_mes timestamptz := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  gasto_tarefa numeric;
  novo uuid;
BEGIN
  IF jardis_usuario_atual() IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, 'sem_usuario'; RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('jardis_orcamento'));
  SELECT valor INTO cfg FROM configuracoes_plataforma WHERE chave = 'orcamento';
  IF cfg IS NULL OR coalesce((cfg->>'servicosPagos')::boolean, false) = false THEN
    RETURN QUERY SELECT NULL::uuid, 'servicos_pagos_desligados'; RETURN;
  END IF;
  IF p_valor IS NULL OR p_valor <= 0 THEN
    RETURN QUERY SELECT NULL::uuid, 'custo_desconhecido'; RETURN;
  END IF;
  IF p_valor > coalesce((cfg->>'limitePorSolicitacaoUSD')::numeric, 0) THEN
    RETURN QUERY SELECT NULL::uuid, 'limite_por_solicitacao'; RETURN;
  END IF;
  IF p_tarefa IS NOT NULL THEN
    SELECT coalesce(sum(CASE WHEN c.estado = 'reservada' THEN c.custo_reservado
                             ELSE coalesce(c.custo_estimado, c.custo_reservado) END), 0)
      INTO gasto_tarefa
      FROM consumo_servicos c
     WHERE c.tarefa_id = p_tarefa AND c.estado IN ('reservada', 'sucesso', 'falha');
    IF gasto_tarefa + p_valor > coalesce((cfg->>'limitePorTarefaUSD')::numeric, 0) THEN
      RETURN QUERY SELECT NULL::uuid, 'limite_por_tarefa'; RETURN;
    END IF;
  END IF;
  IF jardis_gasto_usd(inicio_dia) + p_valor > coalesce((cfg->>'limiteDiarioUSD')::numeric, 0) THEN
    RETURN QUERY SELECT NULL::uuid, 'limite_diario'; RETURN;
  END IF;
  IF jardis_gasto_usd(inicio_mes) + p_valor > coalesce((cfg->>'limiteMensalUSD')::numeric, 0) THEN
    RETURN QUERY SELECT NULL::uuid, 'limite_mensal'; RETURN;
  END IF;
  INSERT INTO consumo_servicos (tipo, provedor, modelo, usuario_id, contexto_id, agente, tarefa_id, conversa_id,
                                estado, custo_reservado, moeda)
  VALUES (p_tipo, p_provedor, p_modelo, jardis_usuario_atual(), p_contexto, p_agente, p_tarefa, p_conversa,
          'reservada', p_valor, 'USD')
  RETURNING consumo_servicos.id INTO novo;
  RETURN QUERY SELECT novo, NULL::text;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION jardis_gravar_estado_provedor(p_chave text, p_valor jsonb) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF jardis_usuario_atual() IS NULL OR p_chave NOT IN ('estado:serpapi', 'estado:vercel') THEN
    RAISE EXCEPTION 'estado de provedor recusado';
  END IF;
  INSERT INTO configuracoes_plataforma (chave, valor, atualizado_em, atualizado_por)
  VALUES (p_chave, p_valor, now(), jardis_usuario_atual())
  ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
END $$;
