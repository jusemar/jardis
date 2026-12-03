CREATE TABLE "preferencias_usuario" (
	"usuario_id" text PRIMARY KEY NOT NULL,
	"modo_fim_da_fala" text DEFAULT 'pausado' NOT NULL,
	"silencio_personalizado_ms" integer,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "preferencias_modo_valido" CHECK ("preferencias_usuario"."modo_fim_da_fala" in ('rapido','normal','pausado','muito_pausado','personalizado','manual')),
	CONSTRAINT "preferencias_silencio_valido" CHECK ("preferencias_usuario"."silencio_personalizado_ms" is null or "preferencias_usuario"."silencio_personalizado_ms" between 500 and 5000)
);
--> statement-breakpoint
ALTER TABLE "preferencias_usuario" ADD CONSTRAINT "preferencias_usuario_usuario_id_user_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;