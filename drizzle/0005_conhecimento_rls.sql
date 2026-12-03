-- Etapa 11: conversa Geral (transversal) e isolamento do conhecimento por contexto (RLS).
-- O papel jardis_app continua sem BYPASSRLS. A aplicação informa por transação:
--   app.usuario_id, app.contexto_id (nulo na Geral) e app.modo ('contexto' | 'geral').
-- O modo 'geral' só vale se o PRÓPRIO BANCO confirmar a autorização transversal explícita do usuário.

-- Funções ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION jardis_tem_acesso_transversal() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM perfis_plataforma p
                  WHERE p.usuario_id = jardis_usuario_atual() AND p.ativo AND p.acesso_transversal)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION jardis_modo_geral() RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.modo', true), '') = 'geral' AND jardis_tem_acesso_transversal()
$$;
--> statement-breakpoint
-- Um contexto é visível se houver vínculo ativo E (for o contexto ativo OU a transação for Geral autorizada).
CREATE OR REPLACE FUNCTION jardis_pode_ver_contexto(c uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT jardis_tem_vinculo(c) AND (c = jardis_contexto_atual() OR jardis_modo_geral())
$$;
--> statement-breakpoint
-- Usado só pelo laço de sincronização do vault integrado do proprietário (processo do servidor).
CREATE OR REPLACE FUNCTION jardis_proprietario_id() RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT usuario_id FROM perfis_plataforma WHERE papel = 'proprietario' AND ativo ORDER BY criado_em LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION jardis_tem_acesso_transversal(), jardis_proprietario_id() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION jardis_tem_acesso_transversal(), jardis_modo_geral(), jardis_pode_ver_contexto(uuid), jardis_proprietario_id() TO jardis_app;
--> statement-breakpoint

-- Autorização transversal explícita do proprietário existente (decisão do proprietário na Etapa 11).
UPDATE perfis_plataforma SET acesso_transversal = true WHERE papel = 'proprietario' AND ativo;
--> statement-breakpoint

-- Conversas e mensagens: contexto específico (como antes) OU Geral (contexto nulo, modo geral autorizado).
DROP POLICY conversas_isolamento ON conversas;
--> statement-breakpoint
CREATE POLICY conversas_isolamento ON conversas FOR ALL TO jardis_app
  USING (usuario_id = jardis_usuario_atual() AND (
    (contexto_id IS NOT NULL AND contexto_id = jardis_contexto_atual() AND jardis_tem_vinculo(contexto_id))
    OR (contexto_id IS NULL AND jardis_contexto_atual() IS NULL AND jardis_modo_geral())))
  WITH CHECK (usuario_id = jardis_usuario_atual() AND (
    (contexto_id IS NOT NULL AND contexto_id = jardis_contexto_atual() AND jardis_tem_vinculo(contexto_id))
    OR (contexto_id IS NULL AND jardis_contexto_atual() IS NULL AND jardis_modo_geral())));
--> statement-breakpoint
DROP POLICY mensagens_isolamento ON mensagens;
--> statement-breakpoint
CREATE POLICY mensagens_isolamento ON mensagens FOR ALL TO jardis_app
  USING (contexto_id IS NOT DISTINCT FROM jardis_contexto_atual()
    AND EXISTS (SELECT 1 FROM conversas c WHERE c.id = conversa_id AND c.contexto_id IS NOT DISTINCT FROM mensagens.contexto_id))
  WITH CHECK (contexto_id IS NOT DISTINCT FROM jardis_contexto_atual()
    AND EXISTS (SELECT 1 FROM conversas c WHERE c.id = conversa_id AND c.contexto_id IS NOT DISTINCT FROM mensagens.contexto_id));
--> statement-breakpoint

-- Privilégios do conhecimento (sem DELETE onde há histórico: exclusão = arquivamento) ----------
GRANT SELECT, INSERT, UPDATE ON entidades, fatos, relacoes, conflitos_conhecimento TO jardis_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON entidade_apelidos TO jardis_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON documentos_busca, indice_termos, notas_projetadas TO jardis_app;
--> statement-breakpoint
-- Histórico: só acrescenta; a única alteração permitida é marcar a projeção como feita.
GRANT SELECT, INSERT ON alteracoes_conhecimento TO jardis_app;
--> statement-breakpoint
GRANT UPDATE (projetado_em) ON alteracoes_conhecimento TO jardis_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE alteracoes_conhecimento_id_seq TO jardis_app;
--> statement-breakpoint

-- RLS do conhecimento ------------------------------------------------------------------------
ALTER TABLE entidades ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE entidade_apelidos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE fatos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE relacoes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conflitos_conhecimento ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE alteracoes_conhecimento ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE documentos_busca ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE indice_termos ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE notas_projetadas ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY entidades_escopo ON entidades FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint
CREATE POLICY entidade_apelidos_escopo ON entidade_apelidos FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint
CREATE POLICY fatos_escopo ON fatos FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint
CREATE POLICY relacoes_escopo ON relacoes FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint
CREATE POLICY conflitos_escopo ON conflitos_conhecimento FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint
CREATE POLICY alteracoes_escopo ON alteracoes_conhecimento FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint
CREATE POLICY documentos_busca_escopo ON documentos_busca FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint
CREATE POLICY indice_termos_escopo ON indice_termos FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
--> statement-breakpoint
CREATE POLICY notas_projetadas_escopo ON notas_projetadas FOR ALL TO jardis_app
  USING (jardis_pode_ver_contexto(contexto_id)) WITH CHECK (jardis_pode_ver_contexto(contexto_id));
