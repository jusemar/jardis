-- Etapa 12.1: agentes, tarefas persistentes, eventos de execução e aprovações humanas.
-- Fila no próprio PostgreSQL (FOR UPDATE SKIP LOCKED), sem Redis. RLS como no conhecimento:
-- só o solicitante, só contextos que ele pode ver (Geral exige autorização transversal confirmada pelo banco).

CREATE TYPE "public"."estado_agente" AS ENUM('ativo', 'pausado');
--> statement-breakpoint
CREATE TYPE "public"."estado_tarefa" AS ENUM('pendente', 'planejamento', 'execucao', 'aguardando_autorizacao', 'concluida', 'falhou', 'cancelada');
--> statement-breakpoint
CREATE TYPE "public"."estado_aprovacao" AS ENUM('pendente', 'aprovada', 'negada', 'usada', 'expirada');
--> statement-breakpoint
CREATE TABLE "agentes" (
  "slug" text PRIMARY KEY NOT NULL,
  "nome" text NOT NULL,
  "especialidade" text NOT NULL,
  "estado" "estado_agente" DEFAULT 'ativo' NOT NULL,
  "provedor" text,
  "modelo" text,
  "atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tarefas" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "contexto_id" uuid NOT NULL REFERENCES "contextos"("id") ON DELETE cascade,
  "solicitante_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "agente" text NOT NULL REFERENCES "agentes"("slug"),
  "tarefa_pai_id" uuid REFERENCES "tarefas"("id") ON DELETE set null,
  "conversa_id" uuid REFERENCES "conversas"("id") ON DELETE set null,
  "objetivo" text NOT NULL,
  "parametros" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "estado" "estado_tarefa" DEFAULT 'pendente' NOT NULL,
  "etapas_previstas" integer DEFAULT 0 NOT NULL,
  "etapas_concluidas" integer DEFAULT 0 NOT NULL,
  "etapa_atual" text,
  "resultado" jsonb,
  "erro" text,
  "chave_duplicidade" text NOT NULL,
  "tentativas" integer DEFAULT 0 NOT NULL,
  "cancelamento_solicitado" boolean DEFAULT false NOT NULL,
  "modelo" text,
  "criada_em" timestamp with time zone DEFAULT now() NOT NULL,
  "iniciada_em" timestamp with time zone,
  "concluida_em" timestamp with time zone,
  "sinal_em" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "tarefas_contexto_idx" ON "tarefas" ("contexto_id", "criada_em");
--> statement-breakpoint
CREATE INDEX "tarefas_estado_idx" ON "tarefas" ("estado", "criada_em");
--> statement-breakpoint
CREATE UNIQUE INDEX "tarefas_ativa_unica_idx" ON "tarefas" ("contexto_id", "chave_duplicidade")
  WHERE estado in ('pendente','planejamento','execucao','aguardando_autorizacao');
--> statement-breakpoint
CREATE TABLE "tarefa_eventos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tarefa_id" uuid NOT NULL REFERENCES "tarefas"("id") ON DELETE cascade,
  "contexto_id" uuid NOT NULL REFERENCES "contextos"("id") ON DELETE cascade,
  "ocorrido_em" timestamp with time zone DEFAULT now() NOT NULL,
  "tipo" text NOT NULL,
  "descricao" text NOT NULL,
  "dados" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "tarefa_eventos_tarefa_idx" ON "tarefa_eventos" ("tarefa_id", "ocorrido_em");
--> statement-breakpoint
CREATE TABLE "aprovacoes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "contexto_id" uuid NOT NULL REFERENCES "contextos"("id") ON DELETE cascade,
  "tarefa_id" uuid REFERENCES "tarefas"("id") ON DELETE set null,
  "agente" text NOT NULL,
  "acao" text NOT NULL,
  "parametros" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "destinatario" text,
  "assinatura" text NOT NULL,
  "responsavel_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "estado" "estado_aprovacao" DEFAULT 'pendente' NOT NULL,
  "valida_ate" timestamp with time zone NOT NULL,
  "criada_em" timestamp with time zone DEFAULT now() NOT NULL,
  "decidida_em" timestamp with time zone,
  "decidida_por" text,
  "usada_em" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "aprovacoes_contexto_idx" ON "aprovacoes" ("contexto_id", "estado");
--> statement-breakpoint

-- Privilégios (sem DELETE: tarefas, eventos e aprovações são histórico) ---------------------
GRANT SELECT ON agentes TO jardis_app;
--> statement-breakpoint
GRANT UPDATE (estado, provedor, modelo, atualizado_em) ON agentes TO jardis_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON tarefas, aprovacoes TO jardis_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON tarefa_eventos TO jardis_app;
--> statement-breakpoint

ALTER TABLE agentes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tarefas ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tarefa_eventos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE aprovacoes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Catálogo de agentes: leitura por usuários autenticados; configuração só pelo proprietário.
CREATE POLICY agentes_leitura ON agentes FOR SELECT TO jardis_app USING (jardis_usuario_atual() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY agentes_config ON agentes FOR UPDATE TO jardis_app
  USING (jardis_eh_proprietario()) WITH CHECK (jardis_eh_proprietario());
--> statement-breakpoint
CREATE POLICY tarefas_escopo ON tarefas FOR ALL TO jardis_app
  USING (solicitante_id = jardis_usuario_atual() AND jardis_pode_ver_contexto(contexto_id))
  WITH CHECK (solicitante_id = jardis_usuario_atual() AND jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint
CREATE POLICY tarefa_eventos_escopo ON tarefa_eventos FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)
    AND EXISTS (SELECT 1 FROM tarefas t WHERE t.id = tarefa_id AND t.contexto_id = tarefa_eventos.contexto_id))
  WITH CHECK (jardis_pode_ver_contexto(contexto_id)
    AND EXISTS (SELECT 1 FROM tarefas t WHERE t.id = tarefa_id AND t.contexto_id = tarefa_eventos.contexto_id));
--> statement-breakpoint
CREATE POLICY aprovacoes_escopo ON aprovacoes FOR ALL TO jardis_app
  USING (responsavel_id = jardis_usuario_atual() AND jardis_pode_ver_contexto(contexto_id))
  WITH CHECK (responsavel_id = jardis_usuario_atual() AND jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint

-- Fila: o processo do servidor reivindica a próxima tarefa pendente (sem enxergar o conteúdo de outras)
-- e devolve só o necessário para abrir o escopo do solicitante. Agente pausado não recebe tarefas.
CREATE OR REPLACE FUNCTION jardis_reivindicar_tarefa() RETURNS TABLE(id uuid, solicitante_id text, contexto_id uuid)
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  UPDATE tarefas t SET estado = 'planejamento', tentativas = t.tentativas + 1,
         iniciada_em = coalesce(t.iniciada_em, now()), sinal_em = now()
   WHERE t.id = (SELECT x.id FROM tarefas x JOIN agentes a ON a.slug = x.agente
                  WHERE x.estado = 'pendente' AND NOT x.cancelamento_solicitado AND a.estado = 'ativo'
                  ORDER BY x.criada_em FOR UPDATE OF x SKIP LOCKED LIMIT 1)
  RETURNING t.id, t.solicitante_id, t.contexto_id
$$;
--> statement-breakpoint
-- Tarefas "em andamento" sem sinal de vida (servidor reiniciado, queda): nunca ficam como concluídas.
-- Volta para a fila se ainda houver tentativa (as pesquisas são só leitura); senão, falhou.
CREATE OR REPLACE FUNCTION jardis_recuperar_tarefas_interrompidas(limite_segundos integer, max_tentativas integer)
  RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  WITH presas AS (
    SELECT id, tentativas FROM tarefas
     WHERE estado IN ('planejamento', 'execucao')
       AND coalesce(sinal_em, iniciada_em, criada_em) < now() - make_interval(secs => limite_segundos)
     FOR UPDATE SKIP LOCKED),
  alteradas AS (
    UPDATE tarefas t SET
      estado = CASE WHEN p.tentativas < max_tentativas AND NOT t.cancelamento_solicitado THEN 'pendente'::estado_tarefa
                    WHEN t.cancelamento_solicitado THEN 'cancelada'::estado_tarefa
                    ELSE 'falhou'::estado_tarefa END,
      erro = CASE WHEN p.tentativas < max_tentativas THEN t.erro ELSE 'Interrompida (servidor reiniciado ou sem resposta) e sem novas tentativas.' END,
      concluida_em = CASE WHEN p.tentativas < max_tentativas AND NOT t.cancelamento_solicitado THEN NULL ELSE now() END
      FROM presas p WHERE t.id = p.id
    RETURNING t.id, t.contexto_id, t.estado)
  INSERT INTO tarefa_eventos (tarefa_id, contexto_id, tipo, descricao)
    SELECT a.id, a.contexto_id, 'interrompida',
           CASE WHEN a.estado = 'pendente' THEN 'Execução interrompida; a tarefa voltou para a fila (nova tentativa).'
                WHEN a.estado = 'cancelada' THEN 'Execução interrompida; cancelamento confirmado.'
                ELSE 'Execução interrompida; limite de tentativas atingido.' END
      FROM alteradas a;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
--> statement-breakpoint
-- O solicitante perdeu o acesso (vínculo ou perfil desativado) depois de pedir: o executor não enxerga a
-- tarefa pelo RLS. Esta função a encerra como falha SÓ se o acesso realmente não existe mais (não pode ser
-- usada para encerrar tarefas de quem tem acesso).
CREATE OR REPLACE FUNCTION jardis_encerrar_tarefa_sem_acesso(tarefa uuid) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  UPDATE tarefas t SET estado = 'falhou', concluida_em = now(), etapa_atual = NULL,
         erro = 'Sem permissão: o solicitante não tem mais acesso ao contexto da tarefa. Nada foi executado.'
   WHERE t.id = tarefa AND t.estado IN ('planejamento', 'execucao')
     AND NOT EXISTS (SELECT 1 FROM vinculos_contexto v
                       JOIN perfis_plataforma p ON p.usuario_id = v.usuario_id AND p.ativo
                      WHERE v.usuario_id = t.solicitante_id AND v.contexto_id = t.contexto_id AND v.ativo);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN
    INSERT INTO tarefa_eventos (tarefa_id, contexto_id, tipo, descricao)
      SELECT id, contexto_id, 'falhou', 'Solicitante sem acesso ao contexto; nada foi executado.' FROM tarefas WHERE id = tarefa;
  END IF;
  RETURN n > 0;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION jardis_reivindicar_tarefa(), jardis_recuperar_tarefas_interrompidas(integer, integer), jardis_encerrar_tarefa_sem_acesso(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION jardis_reivindicar_tarefa(), jardis_recuperar_tarefas_interrompidas(integer, integer), jardis_encerrar_tarefa_sem_acesso(uuid) TO jardis_app;
--> statement-breakpoint

-- Catálogo inicial (a configuração pode mudar depois; a definição está em src/features/agentes).
INSERT INTO agentes (slug, nome, especialidade, provedor, modelo) VALUES
  ('pesquisa-fornecedores', 'Pesquisa de Fornecedores', 'Localiza fornecedores reais na web pública e organiza informações comerciais verificáveis, com fontes.', 'ollama', 'qwen3.5:2b'),
  ('analise-comercial', 'Análise Comercial', 'Compara os resultados de pesquisa: duplicidades, preços publicados equivalentes, lacunas, qualidade das fontes e recomendações.', NULL, NULL)
ON CONFLICT (slug) DO NOTHING;
