-- Etapa 11: a extensão vector é criada pelo superusuário no bootstrap (scripts/jardis-banco.sh); aqui só é conferida.
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."confirmacao_conhecimento" AS ENUM('fornecido_proprietario', 'fornecido_usuario', 'verificado', 'terceiro', 'nao_confirmado', 'inferencia', 'hipotese');--> statement-breakpoint
CREATE TYPE "public"."origem_conhecimento" AS ENUM('conversa', 'obsidian', 'agente', 'sistema');--> statement-breakpoint
CREATE TYPE "public"."situacao_conflito" AS ENUM('aberto', 'resolvido', 'descartado');--> statement-breakpoint
CREATE TYPE "public"."situacao_entidade" AS ENUM('ativa', 'arquivada');--> statement-breakpoint
CREATE TYPE "public"."tipo_entidade" AS ENUM('fornecedor', 'produto', 'contato', 'cotacao', 'negociacao', 'compra', 'catalogo', 'aprendizado', 'procedimento', 'pessoa', 'conhecimento');--> statement-breakpoint
CREATE TABLE "alteracoes_conhecimento" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"contexto_id" uuid NOT NULL,
	"entidade_id" uuid,
	"evento" text NOT NULL,
	"detalhes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"origem" "origem_conhecimento" NOT NULL,
	"usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"projetado_em" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "conflitos_conhecimento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contexto_id" uuid NOT NULL,
	"entidade_id" uuid,
	"atributo" text,
	"objeto_id" uuid,
	"descricao" text NOT NULL,
	"valor_atual" jsonb,
	"valor_proposto" jsonb,
	"origem" "origem_conhecimento" NOT NULL,
	"confirmacao" "confirmacao_conhecimento",
	"situacao" "situacao_conflito" DEFAULT 'aberto' NOT NULL,
	"usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"resolvido_em" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "documentos_busca" (
	"entidade_id" uuid PRIMARY KEY NOT NULL,
	"contexto_id" uuid NOT NULL,
	"texto" text NOT NULL,
	"comprimento" integer NOT NULL,
	"tsv" "tsvector" GENERATED ALWAYS AS (to_tsvector('portuguese', texto)) STORED,
	"embedding" vector(768),
	"modelo_embedding" text,
	"hash" text NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entidade_apelidos" (
	"entidade_id" uuid NOT NULL,
	"contexto_id" uuid NOT NULL,
	"apelido" text NOT NULL,
	"apelido_normalizado" text NOT NULL,
	CONSTRAINT "entidade_apelidos_entidade_id_apelido_normalizado_pk" PRIMARY KEY("entidade_id","apelido_normalizado")
);
--> statement-breakpoint
CREATE TABLE "entidades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contexto_id" uuid NOT NULL,
	"tipo" "tipo_entidade" NOT NULL,
	"nome" text NOT NULL,
	"chave" text NOT NULL,
	"identificadores" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"anotacoes" text DEFAULT '' NOT NULL,
	"situacao" "situacao_entidade" DEFAULT 'ativa' NOT NULL,
	"versao" integer DEFAULT 1 NOT NULL,
	"origem" "origem_conhecimento" NOT NULL,
	"confirmacao" "confirmacao_conhecimento" NOT NULL,
	"criado_por" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fatos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contexto_id" uuid NOT NULL,
	"entidade_id" uuid NOT NULL,
	"atributo" text NOT NULL,
	"objeto_id" uuid,
	"valor" jsonb NOT NULL,
	"valor_texto" text NOT NULL,
	"confirmacao" "confirmacao_conhecimento" NOT NULL,
	"origem" "origem_conhecimento" NOT NULL,
	"revisado_proprietario" boolean DEFAULT false NOT NULL,
	"valido_de" timestamp with time zone DEFAULT now() NOT NULL,
	"valido_ate" timestamp with time zone,
	"substituido_por" uuid,
	"motivo_encerramento" text,
	"usuario_id" text,
	"conversa_id" uuid,
	"evidencia" text DEFAULT '' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "indice_termos" (
	"entidade_id" uuid NOT NULL,
	"contexto_id" uuid NOT NULL,
	"termo" text NOT NULL,
	"frequencia" real NOT NULL,
	CONSTRAINT "indice_termos_entidade_id_termo_pk" PRIMARY KEY("entidade_id","termo")
);
--> statement-breakpoint
CREATE TABLE "notas_projetadas" (
	"entidade_id" uuid PRIMARY KEY NOT NULL,
	"contexto_id" uuid NOT NULL,
	"caminho" text NOT NULL,
	"hash_arquivo" text NOT NULL,
	"dados_gerados" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"anotacoes_geradas" text DEFAULT '' NOT NULL,
	"versao_entidade" integer NOT NULL,
	"pendencia" text,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "relacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contexto_id" uuid NOT NULL,
	"origem_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"destino_id" uuid NOT NULL,
	"ativa" boolean DEFAULT true NOT NULL,
	"origem" "origem_conhecimento" NOT NULL,
	"confirmacao" "confirmacao_conhecimento" NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"encerrada_em" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "conversas" ALTER COLUMN "contexto_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "mensagens" ALTER COLUMN "contexto_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "perfis_plataforma" ADD COLUMN "acesso_transversal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "alteracoes_conhecimento" ADD CONSTRAINT "alteracoes_conhecimento_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alteracoes_conhecimento" ADD CONSTRAINT "alteracoes_conhecimento_entidade_id_entidades_id_fk" FOREIGN KEY ("entidade_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflitos_conhecimento" ADD CONSTRAINT "conflitos_conhecimento_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflitos_conhecimento" ADD CONSTRAINT "conflitos_conhecimento_entidade_id_entidades_id_fk" FOREIGN KEY ("entidade_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflitos_conhecimento" ADD CONSTRAINT "conflitos_conhecimento_usuario_id_user_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documentos_busca" ADD CONSTRAINT "documentos_busca_entidade_id_entidades_id_fk" FOREIGN KEY ("entidade_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documentos_busca" ADD CONSTRAINT "documentos_busca_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entidade_apelidos" ADD CONSTRAINT "entidade_apelidos_entidade_id_entidades_id_fk" FOREIGN KEY ("entidade_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entidade_apelidos" ADD CONSTRAINT "entidade_apelidos_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entidades" ADD CONSTRAINT "entidades_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entidades" ADD CONSTRAINT "entidades_criado_por_user_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fatos" ADD CONSTRAINT "fatos_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fatos" ADD CONSTRAINT "fatos_entidade_id_entidades_id_fk" FOREIGN KEY ("entidade_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fatos" ADD CONSTRAINT "fatos_objeto_id_entidades_id_fk" FOREIGN KEY ("objeto_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fatos" ADD CONSTRAINT "fatos_usuario_id_user_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fatos" ADD CONSTRAINT "fatos_conversa_id_conversas_id_fk" FOREIGN KEY ("conversa_id") REFERENCES "public"."conversas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indice_termos" ADD CONSTRAINT "indice_termos_entidade_id_entidades_id_fk" FOREIGN KEY ("entidade_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indice_termos" ADD CONSTRAINT "indice_termos_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_projetadas" ADD CONSTRAINT "notas_projetadas_entidade_id_entidades_id_fk" FOREIGN KEY ("entidade_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_projetadas" ADD CONSTRAINT "notas_projetadas_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relacoes" ADD CONSTRAINT "relacoes_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relacoes" ADD CONSTRAINT "relacoes_origem_id_entidades_id_fk" FOREIGN KEY ("origem_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relacoes" ADD CONSTRAINT "relacoes_destino_id_entidades_id_fk" FOREIGN KEY ("destino_id") REFERENCES "public"."entidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alteracoes_entidade_idx" ON "alteracoes_conhecimento" USING btree ("entidade_id","criado_em");--> statement-breakpoint
CREATE INDEX "alteracoes_pendentes_idx" ON "alteracoes_conhecimento" USING btree ("projetado_em");--> statement-breakpoint
CREATE INDEX "conflitos_abertos_idx" ON "conflitos_conhecimento" USING btree ("contexto_id","situacao");--> statement-breakpoint
CREATE INDEX "documentos_busca_tsv_idx" ON "documentos_busca" USING gin ("tsv");--> statement-breakpoint
CREATE INDEX "documentos_busca_contexto_idx" ON "documentos_busca" USING btree ("contexto_id");--> statement-breakpoint
CREATE INDEX "entidade_apelidos_busca_idx" ON "entidade_apelidos" USING btree ("contexto_id","apelido_normalizado");--> statement-breakpoint
CREATE UNIQUE INDEX "entidades_chave_idx" ON "entidades" USING btree ("contexto_id","tipo","chave");--> statement-breakpoint
CREATE INDEX "entidades_contexto_tipo_idx" ON "entidades" USING btree ("contexto_id","tipo","atualizado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "fatos_atual_idx" ON "fatos" USING btree ("entidade_id","atributo",coalesce("objeto_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "fatos"."valido_ate" is null;--> statement-breakpoint
CREATE INDEX "fatos_entidade_idx" ON "fatos" USING btree ("entidade_id","criado_em");--> statement-breakpoint
CREATE INDEX "fatos_objeto_idx" ON "fatos" USING btree ("objeto_id");--> statement-breakpoint
CREATE INDEX "indice_termos_termo_idx" ON "indice_termos" USING btree ("termo","contexto_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notas_projetadas_caminho_idx" ON "notas_projetadas" USING btree ("caminho");--> statement-breakpoint
CREATE UNIQUE INDEX "relacoes_ativa_idx" ON "relacoes" USING btree ("origem_id","tipo","destino_id") WHERE "relacoes"."ativa";--> statement-breakpoint
CREATE INDEX "relacoes_destino_idx" ON "relacoes" USING btree ("destino_id");