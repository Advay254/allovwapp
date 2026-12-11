CREATE TABLE "allov"."view_once_captures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"provider_message_id" text NOT NULL,
	"chat_id" text NOT NULL,
	"sender_jid" text NOT NULL,
	"sender_name" text,
	"kind" text NOT NULL,
	"caption" text,
	"mimetype" text,
	"storage_key" text,
	"size" integer,
	"received_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "allov"."view_once_captures" ADD CONSTRAINT "view_once_captures_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."view_once_captures" ADD CONSTRAINT "view_once_captures_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "view_once_provider_id_idx" ON "allov"."view_once_captures" USING btree ("session_id","provider_message_id");
--> statement-breakpoint
CREATE INDEX "view_once_workspace_received_idx" ON "allov"."view_once_captures" USING btree ("workspace_id","received_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "view_once_expires_idx" ON "allov"."view_once_captures" USING btree ("expires_at");
