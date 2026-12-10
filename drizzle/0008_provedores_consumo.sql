-- Etapa 12.1 (central de pesquisa, provedores, consumo e configurações).
-- Tudo no PostgreSQL existente. O papel jardis_app continua sem BYPASSRLS.
--   configuracoes_plataforma: configurações NÃO secretas (voz, orçamento, provedores); escrita só do proprietário.
--   credenciais_provedores:  credenciais CIFRADAS (AES-256-GCM; a chave fica só no ambiente do servidor).
--                            O texto cifrado só sai por função SECURITY DEFINER; a máscara, só para o proprietário.
--   consumo_servicos:        telemetria persistente (IA e pesquisa), reservas e conciliação.
--   cache_pesquisas:         reaproveitamento de pesquisas recentes por contexto (sem vazar entre empresas).
-- Reservas de orçamento e de franquia usam trava transacional (pg_advisory_xact_lock): pedidos
-- concorrentes nunca ultrapassam o limite.

CREATE TABLE "configuracoes_plataforma" (
  "chave" text PRIMARY KEY NOT NULL,
  "valor" jsonb NOT NULL,
  "atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
  "atualizado_por" text REFERENCES "user"("id") ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE "credenciais_provedores" (
  "provedor" text PRIMARY KEY NOT NULL,
  "cifrado" text NOT NULL,
  "mascara" text NOT NULL,
  "atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
  "atualizado_por" text REFERENCES "user"("id") ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE "consumo_servicos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "ocorrido_em" timestamp with time zone DEFAULT now() NOT NULL,
  "tipo" text NOT NULL CHECK ("tipo" IN ('ia', 'pesquisa')),
  "provedor" text NOT NULL,
  "modelo" text,
  "mecanismo" text,
  "usuario_id" text REFERENCES "user"("id") ON DELETE set null,
  "contexto_id" uuid REFERENCES "contextos"("id") ON DELETE set null,
  "agente" text,
  "conversa_id" uuid REFERENCES "conversas"("id") ON DELETE set null,
  "tarefa_id" uuid REFERENCES "tarefas"("id") ON DELETE set null,
  "solicitacao_id" text,
  "estado" text NOT NULL CHECK ("estado" IN ('reservada', 'sucesso', 'falha', 'bloqueada', 'cache', 'liberada')),
  "latencia_ms" integer,
  "tokens_entrada" integer,
  "tokens_saida" integer,
  "tokens_cache" integer,
  "pesquisas" integer,
  -- Contou na franquia/cobrança do provedor? NULL = não informado pelo provedor (≠ falso).
  "cobrada" boolean,
  "custo_estimado" numeric(14, 6),
  "custo_reservado" numeric(14, 6),
  "moeda" text,
  "preco_ref" jsonb,
  "detalhe" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "consumo_servicos_periodo_idx" ON "consumo_servicos" ("tipo", "provedor", "ocorrido_em");
--> statement-breakpoint
CREATE TABLE "cache_pesquisas" (
  "contexto_id" uuid NOT NULL REFERENCES "contextos"("id") ON DELETE cascade,
  "chave" text NOT NULL,
  "consulta" text NOT NULL,
  "provedor" text NOT NULL,
  "mecanismo" text,
  "resultados" jsonb NOT NULL,
  "criado_em" timestamp with time zone DEFAULT now() NOT NULL,
  "expira_em" timestamp with time zone NOT NULL,
  PRIMARY KEY ("contexto_id", "chave")
);
--> statement-breakpoint

-- Privilégios ----------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON configuracoes_plataforma TO jardis_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON credenciais_provedores TO jardis_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON consumo_servicos TO jardis_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON cache_pesquisas TO jardis_app;
--> statement-breakpoint
ALTER TABLE configuracoes_plataforma ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE credenciais_provedores ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE consumo_servicos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE cache_pesquisas ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- Políticas --------------------------------------------------------------------
CREATE POLICY configuracoes_leitura ON configuracoes_plataforma FOR SELECT TO jardis_app
  USING (jardis_usuario_atual() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY configuracoes_inclusao ON configuracoes_plataforma FOR INSERT TO jardis_app
  WITH CHECK (jardis_eh_proprietario());
--> statement-breakpoint
CREATE POLICY configuracoes_alteracao ON configuracoes_plataforma FOR UPDATE TO jardis_app
  USING (jardis_eh_proprietario()) WITH CHECK (jardis_eh_proprietario());
--> statement-breakpoint
-- Credenciais: só o proprietário vê (a máscara) e altera. O cifrado só sai pela função abaixo.
CREATE POLICY credenciais_proprietario ON credenciais_provedores FOR ALL TO jardis_app
  USING (jardis_eh_proprietario()) WITH CHECK (jardis_eh_proprietario());
--> statement-breakpoint
CREATE POLICY consumo_leitura ON consumo_servicos FOR SELECT TO jardis_app
  USING (jardis_eh_proprietario() OR usuario_id = jardis_usuario_atual());
--> statement-breakpoint
CREATE POLICY consumo_inclusao ON consumo_servicos FOR INSERT TO jardis_app
  WITH CHECK (usuario_id = jardis_usuario_atual());
--> statement-breakpoint
CREATE POLICY consumo_conciliacao ON consumo_servicos FOR UPDATE TO jardis_app
  USING (usuario_id = jardis_usuario_atual()) WITH CHECK (usuario_id = jardis_usuario_atual());
--> statement-breakpoint
CREATE POLICY cache_pesquisas_escopo ON cache_pesquisas FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint

-- Funções ----------------------------------------------------------------------
-- Texto CIFRADO de uma credencial, para o servidor usar a ferramenta em nome de um usuário autenticado
-- (agentes e conversas). Decifrar exige a chave do ambiente do servidor; o banco sozinho não basta.
CREATE OR REPLACE FUNCTION jardis_credencial_cifrada(p text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.cifrado FROM credenciais_provedores c
   WHERE c.provedor = p AND jardis_usuario_atual() IS NOT NULL
$$;
--> statement-breakpoint
-- Gasto em USD que conta para os limites: estimado das execuções + reservado das reservas em aberto
-- (reservas com mais de 15 min sem conciliação são tratadas como abandonadas).
CREATE OR REPLACE FUNCTION jardis_gasto_usd(desde timestamptz) RETURNS numeric
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(CASE WHEN c.estado = 'reservada' THEN c.custo_reservado
                           ELSE coalesce(c.custo_estimado, c.custo_reservado) END), 0)
    FROM consumo_servicos c
   WHERE c.ocorrido_em >= desde AND coalesce(c.moeda, 'USD') = 'USD'
     AND (c.estado IN ('sucesso', 'falha')
          OR (c.estado = 'reservada' AND c.ocorrido_em > now() - interval '15 minutes'))
     AND (c.custo_estimado IS NOT NULL OR c.custo_reservado IS NOT NULL)
$$;
--> statement-breakpoint
-- Reserva de orçamento ANTES de uma chamada paga. Lê os limites persistentes (configuração 'orcamento'),
-- trava a decisão (pedidos concorrentes são serializados) e grava a reserva. Devolve o id ou o motivo.
CREATE OR REPLACE FUNCTION jardis_reservar_orcamento(
  p_tipo text, p_provedor text, p_modelo text, p_valor numeric,
  p_contexto uuid, p_agente text, p_tarefa uuid, p_conversa uuid
) RETURNS TABLE(id uuid, motivo text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg jsonb;
  inicio_dia timestamptz := date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
  inicio_mes timestamptz := date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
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
-- Reserva de UMA pesquisa na franquia de um provedor (ex.: SerpApi), com base no saldo OFICIAL da última
-- sincronização (Account API) mais o que o Jardis reservou/consumiu depois dela. Serializa os pedidos.
--   p_restante_oficial: pesquisas restantes informadas pelo provedor na sincronização;
--   p_hora_oficial / p_limite_hora: pesquisas na hora corrente e limite por hora (NULL = sem limite informado);
--   p_uso_mes_oficial / p_limite_autorizado: uso do mês e teto autorizado pelo proprietário (NULL = sem teto extra).
CREATE OR REPLACE FUNCTION jardis_reservar_pesquisa(
  p_provedor text, p_mecanismo text, p_sincronizado timestamptz,
  p_restante_oficial integer, p_hora_oficial integer, p_limite_hora integer,
  p_uso_mes_oficial integer, p_limite_autorizado integer,
  p_contexto uuid, p_agente text, p_tarefa uuid, p_conversa uuid
) RETURNS TABLE(id uuid, motivo text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  locais integer;
  locais_hora integer;
  novo uuid;
BEGIN
  IF jardis_usuario_atual() IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, 'sem_usuario'; RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('jardis_pesquisa_' || p_provedor));
  -- Consumo local ainda não refletido no saldo oficial: TODAS as reservas em aberto (até 10 min, mesmo
  -- anteriores à sincronização: a pesquisa pode não ter chegado ao provedor quando o saldo foi lido) e
  -- as pesquisas cobradas depois da sincronização. Conservador: pode sobrar, nunca ultrapassar.
  SELECT count(*) INTO locais FROM consumo_servicos c
   WHERE c.tipo = 'pesquisa' AND c.provedor = p_provedor
     AND ((c.estado = 'reservada' AND c.ocorrido_em > now() - interval '10 minutes')
          OR (c.estado = 'sucesso' AND c.cobrada IS DISTINCT FROM false AND c.ocorrido_em > p_sincronizado));
  SELECT count(*) INTO locais_hora FROM consumo_servicos c
   WHERE c.tipo = 'pesquisa' AND c.provedor = p_provedor
     AND ((c.estado = 'reservada' AND c.ocorrido_em > now() - interval '10 minutes')
          OR (c.estado = 'sucesso' AND c.cobrada IS DISTINCT FROM false
              AND c.ocorrido_em > greatest(p_sincronizado, now() - interval '1 hour')));
  IF p_restante_oficial IS NULL OR p_restante_oficial - locais <= 0 THEN
    RETURN QUERY SELECT NULL::uuid, 'franquia_esgotada'; RETURN;
  END IF;
  IF p_limite_hora IS NOT NULL AND coalesce(p_hora_oficial, 0) + locais_hora >= p_limite_hora THEN
    RETURN QUERY SELECT NULL::uuid, 'limite_por_hora'; RETURN;
  END IF;
  IF p_limite_autorizado IS NOT NULL AND coalesce(p_uso_mes_oficial, 0) + locais >= p_limite_autorizado THEN
    RETURN QUERY SELECT NULL::uuid, 'limite_autorizado'; RETURN;
  END IF;
  INSERT INTO consumo_servicos (tipo, provedor, mecanismo, usuario_id, contexto_id, agente, tarefa_id, conversa_id,
                                estado, pesquisas)
  VALUES ('pesquisa', p_provedor, p_mecanismo, jardis_usuario_atual(), p_contexto, p_agente, p_tarefa, p_conversa,
          'reservada', 1)
  RETURNING consumo_servicos.id INTO novo;
  RETURN QUERY SELECT novo, NULL::text;
END $$;
--> statement-breakpoint
-- Estado OFICIAL informado por um provedor (ex.: saldo da SerpApi pela Account API), gravado pelo servidor
-- quando uma pesquisa de qualquer usuário autorizado sincroniza. Só chaves 'estado:<provedor>' conhecidas.
CREATE OR REPLACE FUNCTION jardis_gravar_estado_provedor(p_chave text, p_valor jsonb) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF jardis_usuario_atual() IS NULL OR p_chave NOT IN ('estado:serpapi') THEN
    RAISE EXCEPTION 'estado de provedor recusado';
  END IF;
  INSERT INTO configuracoes_plataforma (chave, valor, atualizado_em, atualizado_por)
  VALUES (p_chave, p_valor, now(), jardis_usuario_atual())
  ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION jardis_credencial_cifrada(text), jardis_gasto_usd(timestamptz), jardis_gravar_estado_provedor(text, jsonb),
  jardis_reservar_orcamento(text, text, text, numeric, uuid, text, uuid, uuid),
  jardis_reservar_pesquisa(text, text, timestamptz, integer, integer, integer, integer, integer, uuid, text, uuid, uuid)
  FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION jardis_credencial_cifrada(text), jardis_gasto_usd(timestamptz), jardis_gravar_estado_provedor(text, jsonb),
  jardis_reservar_orcamento(text, text, text, numeric, uuid, text, uuid, uuid),
  jardis_reservar_pesquisa(text, text, timestamptz, integer, integer, integer, integer, integer, uuid, text, uuid, uuid)
  TO jardis_app;
