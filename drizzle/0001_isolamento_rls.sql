-- Etapa 10: isolamento por contexto (RLS) e privilégios mínimos do papel da aplicação.
-- O papel jardis_app NÃO é dono das tabelas e NÃO tem BYPASSRLS: as políticas valem para ele.
-- A aplicação informa o usuário e o contexto por transação:
--   SELECT set_config('app.usuario_id', $1, true), set_config('app.contexto_id', $2, true);

-- Funções auxiliares ---------------------------------------------------------
CREATE OR REPLACE FUNCTION jardis_usuario_atual() RETURNS text
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.usuario_id', true), '') $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION jardis_contexto_atual() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.contexto_id', true), '')::uuid $$;
--> statement-breakpoint
-- SECURITY DEFINER: consulta perfis/vínculos sem depender das políticas dessas tabelas
-- (evita recursão) e sem confiar em nenhuma variável além do usuário da sessão.
CREATE OR REPLACE FUNCTION jardis_eh_proprietario() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM perfis_plataforma p
                  WHERE p.usuario_id = jardis_usuario_atual() AND p.papel = 'proprietario' AND p.ativo)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION jardis_tem_vinculo(c uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM vinculos_contexto v
                   JOIN perfis_plataforma p ON p.usuario_id = v.usuario_id AND p.ativo
                  WHERE v.usuario_id = jardis_usuario_atual() AND v.contexto_id = c AND v.ativo)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION jardis_eh_proprietario() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION jardis_tem_vinculo(uuid) FROM PUBLIC;
--> statement-breakpoint

-- Privilégios ----------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO jardis_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION jardis_usuario_atual(), jardis_contexto_atual(), jardis_eh_proprietario(), jardis_tem_vinculo(uuid) TO jardis_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "user", "session", "account", "verification" TO jardis_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON contextos, perfis_plataforma, vinculos_contexto, delegacoes, conversas, mensagens TO jardis_app;
--> statement-breakpoint
-- Auditoria só acrescenta: sem UPDATE e sem DELETE.
GRANT SELECT, INSERT ON registros_auditoria TO jardis_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE registros_auditoria_id_seq TO jardis_app;
--> statement-breakpoint

-- RLS ------------------------------------------------------------------------
ALTER TABLE contextos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE perfis_plataforma ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE vinculos_contexto ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE delegacoes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conversas ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE mensagens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE registros_auditoria ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- Contextos: vê os contextos com vínculo ativo; o proprietário vê e administra todos.
CREATE POLICY contextos_leitura ON contextos FOR SELECT TO jardis_app
  USING (jardis_eh_proprietario() OR jardis_tem_vinculo(id));
--> statement-breakpoint
CREATE POLICY contextos_gestao ON contextos FOR ALL TO jardis_app
  USING (jardis_eh_proprietario()) WITH CHECK (jardis_eh_proprietario());
--> statement-breakpoint

-- Perfis e vínculos: cada um vê os seus; só o proprietário altera.
CREATE POLICY perfis_leitura ON perfis_plataforma FOR SELECT TO jardis_app
  USING (usuario_id = jardis_usuario_atual() OR jardis_eh_proprietario());
--> statement-breakpoint
CREATE POLICY perfis_gestao ON perfis_plataforma FOR ALL TO jardis_app
  USING (jardis_eh_proprietario()) WITH CHECK (jardis_eh_proprietario());
--> statement-breakpoint
CREATE POLICY vinculos_leitura ON vinculos_contexto FOR SELECT TO jardis_app
  USING (usuario_id = jardis_usuario_atual() OR jardis_eh_proprietario());
--> statement-breakpoint
CREATE POLICY vinculos_gestao ON vinculos_contexto FOR ALL TO jardis_app
  USING (jardis_eh_proprietario()) WITH CHECK (jardis_eh_proprietario());
--> statement-breakpoint

-- Delegações: só o proprietário nesta etapa.
CREATE POLICY delegacoes_proprietario ON delegacoes FOR ALL TO jardis_app
  USING (jardis_eh_proprietario()) WITH CHECK (jardis_eh_proprietario());
--> statement-breakpoint

-- Conversas: só do próprio usuário, só no contexto ATIVO da transação e só com vínculo ativo.
-- Nem o proprietário lê conversas de outros usuários por esta via (privacidade).
CREATE POLICY conversas_isolamento ON conversas FOR ALL TO jardis_app
  USING (usuario_id = jardis_usuario_atual() AND contexto_id = jardis_contexto_atual() AND jardis_tem_vinculo(contexto_id))
  WITH CHECK (usuario_id = jardis_usuario_atual() AND contexto_id = jardis_contexto_atual() AND jardis_tem_vinculo(contexto_id));
--> statement-breakpoint

-- Mensagens: mesmo contexto ativo e conversa visível (a subconsulta também passa pelo RLS de conversas).
CREATE POLICY mensagens_isolamento ON mensagens FOR ALL TO jardis_app
  USING (contexto_id = jardis_contexto_atual() AND EXISTS (SELECT 1 FROM conversas c WHERE c.id = conversa_id AND c.contexto_id = mensagens.contexto_id))
  WITH CHECK (contexto_id = jardis_contexto_atual() AND EXISTS (SELECT 1 FROM conversas c WHERE c.id = conversa_id AND c.contexto_id = mensagens.contexto_id));
--> statement-breakpoint

-- Auditoria: qualquer operação da aplicação registra; só o proprietário lê.
CREATE POLICY auditoria_insercao ON registros_auditoria FOR INSERT TO jardis_app WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY auditoria_leitura ON registros_auditoria FOR SELECT TO jardis_app USING (jardis_eh_proprietario());
