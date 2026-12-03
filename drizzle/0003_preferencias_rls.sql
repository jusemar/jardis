-- Preferências individuais: cada usuário lê e altera SOMENTE a própria linha.
GRANT SELECT, INSERT, UPDATE, DELETE ON preferencias_usuario TO jardis_app;
--> statement-breakpoint
ALTER TABLE preferencias_usuario ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY preferencias_proprias ON preferencias_usuario FOR ALL TO jardis_app
  USING (usuario_id = jardis_usuario_atual()) WITH CHECK (usuario_id = jardis_usuario_atual());
