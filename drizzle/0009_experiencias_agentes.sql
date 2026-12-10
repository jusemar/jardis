-- Formação profissional dos agentes (agente 01 — Pesquisa de Fornecedores, 2026-12-10).
-- experiencias_agentes: experiência PROFISSIONAL de cada agente (correções do proprietário,
-- procedimentos aprovados, estratégias úteis, falhas, conhecimentos comprovados, bons exemplos).
-- Distinta do conhecimento empresarial (entidades/fatos) e da informação externa temporária (resultados
-- de tarefas). Nada é apagado: proposta → aprovada | rejeitada → arquivada, com autoria e data.
-- Só o proprietário registra e decide; experiências aprovadas são lidas pelo agente no escopo do
-- solicitante (nunca as de uma empresa que ele não vê). Nada aqui altera instruções, permissões ou
-- competências: essas vivem na ficha versionada no código.

CREATE TABLE "experiencias_agentes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "agente" text NOT NULL REFERENCES "agentes"("slug"),
  "tipo" text NOT NULL CHECK ("tipo" IN ('correcao','procedimento','estrategia','falha','conhecimento','exemplo')),
  "conteudo" text NOT NULL CHECK (length("conteudo") BETWEEN 3 AND 1000),
  "efeito" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "estado" text NOT NULL DEFAULT 'proposta' CHECK ("estado" IN ('proposta','aprovada','rejeitada','arquivada')),
  "contexto_id" uuid REFERENCES "contextos"("id") ON DELETE cascade,
  "tarefa_id" uuid REFERENCES "tarefas"("id") ON DELETE set null,
  "versao_ficha" text NOT NULL,
  "autor_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "criada_em" timestamp with time zone DEFAULT now() NOT NULL,
  "decidida_por" text REFERENCES "user"("id") ON DELETE set null,
  "decidida_em" timestamp with time zone,
  "motivo_decisao" text
);
--> statement-breakpoint
CREATE INDEX "experiencias_agentes_agente_idx" ON "experiencias_agentes" ("agente", "estado");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON experiencias_agentes TO jardis_app;
--> statement-breakpoint
ALTER TABLE experiencias_agentes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Proprietário: tudo (sem DELETE: histórico preservado).
CREATE POLICY experiencias_proprietario ON experiencias_agentes FOR ALL TO jardis_app
  USING (jardis_eh_proprietario()) WITH CHECK (jardis_eh_proprietario());
--> statement-breakpoint
-- Demais usuários (e o agente no escopo deles): só aprovadas, gerais ou de empresas que veem.
CREATE POLICY experiencias_leitura_aprovadas ON experiencias_agentes FOR SELECT TO jardis_app
  USING (
    jardis_usuario_atual() IS NOT NULL
    AND "estado" = 'aprovada'
    AND ("contexto_id" IS NULL OR jardis_pode_ver_contexto("contexto_id"))
  );
