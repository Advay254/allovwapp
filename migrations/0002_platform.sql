ALTER TABLE "allov"."sessions" ADD COLUMN "automation" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "allov"."sessions" ADD COLUMN "retries_answered" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "allov"."sessions" ADD COLUMN "retries_unanswered" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "quoted_provider_id" text;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "emoji" text;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "sender" text;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "meta" jsonb;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "media_info" jsonb;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "media_size" integer;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "simulate" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "edited_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "deleted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "allov"."messages" DROP COLUMN "send_class";
--> statement-breakpoint
ALTER TABLE "allov"."messages" DROP COLUMN "fingerprint";
--> statement-breakpoint
DROP INDEX "allov"."messages_session_created_idx";
--> statement-breakpoint
ALTER TABLE "allov"."webhook_endpoints" ADD COLUMN "session_id" uuid;
--> statement-breakpoint
ALTER TABLE "allov"."webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."webhook_deliveries" ALTER COLUMN "payload" DROP NOT NULL;
--> statement-breakpoint
CREATE TABLE "allov"."workspace_settings" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secrets" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "allov"."workspace_settings" ADD CONSTRAINT "workspace_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "allov"."metrics_hourly" (
	"workspace_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"sent" integer DEFAULT 0 NOT NULL,
	"received" integer DEFAULT 0 NOT NULL,
	"delivered" integer DEFAULT 0 NOT NULL,
	"read" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"webhooks_ok" integer DEFAULT 0 NOT NULL,
	"webhooks_failed" integer DEFAULT 0 NOT NULL,
	"connected_seconds" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "metrics_hourly_workspace_id_session_id_hour_pk" PRIMARY KEY("workspace_id","session_id","hour")
);
--> statement-breakpoint
ALTER TABLE "allov"."metrics_hourly" ADD CONSTRAINT "metrics_hourly_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "metrics_hourly_workspace_hour_idx" ON "allov"."metrics_hourly" USING btree ("workspace_id","hour");
--> statement-breakpoint
CREATE TABLE "allov"."chats" (
	"session_id" uuid NOT NULL,
	"chat_id" text NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text,
	"is_group" boolean DEFAULT false NOT NULL,
	"last_text" text,
	"last_type" text,
	"last_direction" text,
	"last_at" timestamp with time zone NOT NULL,
	"unread" integer DEFAULT 0 NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"paused_until" timestamp with time zone,
	CONSTRAINT "chats_session_id_chat_id_pk" PRIMARY KEY("session_id","chat_id")
);
--> statement-breakpoint
ALTER TABLE "allov"."chats" ADD CONSTRAINT "chats_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."chats" ADD CONSTRAINT "chats_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "chats_session_last_idx" ON "allov"."chats" USING btree ("session_id","last_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "chats_last_idx" ON "allov"."chats" USING btree ("last_at");
--> statement-breakpoint
CREATE TABLE "allov"."session_contacts" (
	"session_id" uuid NOT NULL,
	"jid" text NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_contacts_session_id_jid_pk" PRIMARY KEY("session_id","jid")
);
--> statement-breakpoint
ALTER TABLE "allov"."session_contacts" ADD CONSTRAINT "session_contacts_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_contacts" ADD CONSTRAINT "session_contacts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "session_contacts_seen_idx" ON "allov"."session_contacts" USING btree ("seen_at");
--> statement-breakpoint
CREATE TABLE "allov"."resend_store" (
	"session_id" uuid NOT NULL,
	"provider_message_id" text NOT NULL,
	"workspace_id" uuid NOT NULL,
	"payload" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resend_store_session_id_provider_message_id_pk" PRIMARY KEY("session_id","provider_message_id")
);
--> statement-breakpoint
ALTER TABLE "allov"."resend_store" ADD CONSTRAINT "resend_store_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."resend_store" ADD CONSTRAINT "resend_store_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "resend_store_created_idx" ON "allov"."resend_store" USING btree ("created_at");
--> statement-breakpoint
CREATE TABLE "allov"."statuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"provider_message_id" text NOT NULL,
	"sender_jid" text NOT NULL,
	"sender_name" text,
	"type" text NOT NULL,
	"text" text,
	"mimetype" text,
	"storage_key" text,
	"size" integer,
	"posted_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "allov"."statuses" ADD CONSTRAINT "statuses_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."statuses" ADD CONSTRAINT "statuses_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "statuses_provider_id_idx" ON "allov"."statuses" USING btree ("session_id","provider_message_id");
--> statement-breakpoint
CREATE INDEX "statuses_workspace_posted_idx" ON "allov"."statuses" USING btree ("workspace_id","posted_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "statuses_expires_idx" ON "allov"."statuses" USING btree ("expires_at");
