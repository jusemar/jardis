CREATE TYPE "public"."resultado_auditoria" AS ENUM('permitido', 'negado', 'erro');--> statement-breakpoint
CREATE TYPE "public"."papel_contexto" AS ENUM('administrador', 'colaborador');--> statement-breakpoint
CREATE TYPE "public"."papel_plataforma" AS ENUM('proprietario', 'usuario_autorizado');--> statement-breakpoint
CREATE TYPE "public"."tipo_contexto" AS ENUM('pessoal', 'empresa');--> statement-breakpoint
CREATE TYPE "public"."estado_mensagem" AS ENUM('concluida', 'erro', 'interrompida');--> statement-breakpoint
CREATE TYPE "public"."origem_mensagem" AS ENUM('texto', 'voz');--> statement-breakpoint
CREATE TYPE "public"."papel_mensagem" AS ENUM('usuario', 'assistente');--> statement-breakpoint
CREATE TABLE "registros_auditoria" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ocorrido_em" timestamp with time zone DEFAULT now() NOT NULL,
	"usuario_id" text,
	"contexto_id" uuid,
	"acao" text NOT NULL,
	"recurso" text,
	"resultado" "resultado_auditoria" NOT NULL,
	"detalhes" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contextos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"nome" text NOT NULL,
	"tipo" "tipo_contexto" NOT NULL,
	"descricao" text DEFAULT '' NOT NULL,
	"ficticio" boolean DEFAULT true NOT NULL,
	"dono_usuario_id" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contextos_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "delegacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prestador_contexto_id" uuid NOT NULL,
	"cliente_contexto_id" uuid NOT NULL,
	"escopos" text[] NOT NULL,
	"ativa" boolean DEFAULT false NOT NULL,
	"valida_ate" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "perfis_plataforma" (
	"usuario_id" text PRIMARY KEY NOT NULL,
	"papel" "papel_plataforma" NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vinculos_contexto" (
	"usuario_id" text NOT NULL,
	"contexto_id" uuid NOT NULL,
	"papel" "papel_contexto" NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vinculos_contexto_usuario_id_contexto_id_pk" PRIMARY KEY("usuario_id","contexto_id")
);
--> statement-breakpoint
CREATE TABLE "conversas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contexto_id" uuid NOT NULL,
	"usuario_id" text NOT NULL,
	"titulo" text DEFAULT 'Nova conversa' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mensagens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversa_id" uuid NOT NULL,
	"contexto_id" uuid NOT NULL,
	"papel" "papel_mensagem" NOT NULL,
	"conteudo" text NOT NULL,
	"origem" "origem_mensagem" DEFAULT 'texto' NOT NULL,
	"estado" "estado_mensagem" DEFAULT 'concluida' NOT NULL,
	"metadados" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contextos" ADD CONSTRAINT "contextos_dono_usuario_id_user_id_fk" FOREIGN KEY ("dono_usuario_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delegacoes" ADD CONSTRAINT "delegacoes_prestador_contexto_id_contextos_id_fk" FOREIGN KEY ("prestador_contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delegacoes" ADD CONSTRAINT "delegacoes_cliente_contexto_id_contextos_id_fk" FOREIGN KEY ("cliente_contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "perfis_plataforma" ADD CONSTRAINT "perfis_plataforma_usuario_id_user_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculos_contexto" ADD CONSTRAINT "vinculos_contexto_usuario_id_user_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vinculos_contexto" ADD CONSTRAINT "vinculos_contexto_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversas" ADD CONSTRAINT "conversas_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversas" ADD CONSTRAINT "conversas_usuario_id_user_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_conversa_id_conversas_id_fk" FOREIGN KEY ("conversa_id") REFERENCES "public"."conversas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_contexto_id_contextos_id_fk" FOREIGN KEY ("contexto_id") REFERENCES "public"."contextos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "registros_auditoria_ocorrido_idx" ON "registros_auditoria" USING btree ("ocorrido_em");--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delegacoes_par_idx" ON "delegacoes" USING btree ("prestador_contexto_id","cliente_contexto_id");--> statement-breakpoint
CREATE INDEX "vinculos_contexto_contexto_idx" ON "vinculos_contexto" USING btree ("contexto_id");--> statement-breakpoint
CREATE INDEX "conversas_contexto_usuario_idx" ON "conversas" USING btree ("contexto_id","usuario_id","atualizado_em");--> statement-breakpoint
CREATE INDEX "mensagens_conversa_idx" ON "mensagens" USING btree ("conversa_id","criado_em");