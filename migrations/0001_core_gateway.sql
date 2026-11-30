CREATE TABLE "allov"."sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"desired_state" text DEFAULT 'stopped' NOT NULL,
	"phone_number" text,
	"linked_at" timestamp with time zone,
	"last_connected_at" timestamp with time zone,
	"last_disconnected_at" timestamp with time zone,
	"last_close_code" integer,
	"last_error" text,
	"reconnect_streak" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_status_check" CHECK ("status" IN ('created','connecting','qr_required','connected','reconnecting','disconnected','logged_out','error')),
	CONSTRAINT "sessions_desired_state_check" CHECK ("desired_state" IN ('running','stopped','logout_requested','delete_requested'))
);
--> statement-breakpoint
CREATE TABLE "allov"."session_credentials" (
	"session_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"key" text NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_credentials_session_id_key_pk" PRIMARY KEY("session_id","key")
);
--> statement-breakpoint
CREATE TABLE "allov"."session_leases" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "allov"."session_challenges" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"method" text NOT NULL,
	"state" text NOT NULL,
	"payload" text,
	"failure_reason" text,
	"requested_by" uuid,
	"started_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"code_requested_at" timestamp with time zone,
	"attempt_window_started_at" timestamp with time zone NOT NULL,
	"attempts_in_window" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_challenges_method_check" CHECK ("method" IN ('pairing_code','qr')),
	CONSTRAINT "session_challenges_state_check" CHECK ("state" IN ('requested','ready','linked','failed','cancelled','expired'))
);
--> statement-breakpoint
CREATE TABLE "allov"."session_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"close_code" integer,
	"reason" text,
	"socket_uptime_seconds" integer,
	"instance_id" text
);
--> statement-breakpoint
CREATE TABLE "allov"."api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"secret_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "allov"."messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"chat_id" text NOT NULL,
	"type" text NOT NULL,
	"text" text,
	"media_ref" text,
	"media_data" bytea,
	"media_mimetype" text,
	"media_filename" text,
	"provider_message_id" text,
	"status" text NOT NULL,
	"error" text,
	"send_class" text,
	"fingerprint" text,
	"idempotency_key" text,
	"idempotency_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_direction_check" CHECK ("direction" IN ('inbound','outbound')),
	CONSTRAINT "messages_status_check" CHECK ("status" IN ('queued','sent','delivered','read','failed'))
);
--> statement-breakpoint
CREATE TABLE "allov"."webhook_endpoints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"url" text NOT NULL,
	"secret" text NOT NULL,
	"event_types" text[] NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "allov"."webhook_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_status_code" integer,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_deliveries_status_check" CHECK ("status" IN ('pending','delivered','failed'))
);
--> statement-breakpoint
ALTER TABLE "allov"."sessions" ADD CONSTRAINT "sessions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_credentials" ADD CONSTRAINT "session_credentials_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_credentials" ADD CONSTRAINT "session_credentials_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_leases" ADD CONSTRAINT "session_leases_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_leases" ADD CONSTRAINT "session_leases_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_challenges" ADD CONSTRAINT "session_challenges_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_challenges" ADD CONSTRAINT "session_challenges_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_challenges" ADD CONSTRAINT "session_challenges_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "allov"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_events" ADD CONSTRAINT "session_events_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."session_events" ADD CONSTRAINT "session_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."api_keys" ADD CONSTRAINT "api_keys_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."api_keys" ADD CONSTRAINT "api_keys_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "allov"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD CONSTRAINT "messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD CONSTRAINT "messages_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "allov"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_endpoint_id_webhook_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "allov"."webhook_endpoints"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_workspace_name_idx" ON "allov"."sessions" USING btree ("workspace_id",lower("name"));
--> statement-breakpoint
CREATE INDEX "sessions_workspace_idx" ON "allov"."sessions" USING btree ("workspace_id");
--> statement-breakpoint
CREATE INDEX "session_credentials_session_idx" ON "allov"."session_credentials" USING btree ("session_id");
--> statement-breakpoint
CREATE INDEX "session_leases_expires_idx" ON "allov"."session_leases" USING btree ("expires_at");
--> statement-breakpoint
CREATE INDEX "session_events_session_at_idx" ON "allov"."session_events" USING btree ("session_id","at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "session_events_at_idx" ON "allov"."session_events" USING btree ("at");
--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_prefix_idx" ON "allov"."api_keys" USING btree ("prefix");
--> statement-breakpoint
CREATE INDEX "api_keys_workspace_idx" ON "allov"."api_keys" USING btree ("workspace_id");
--> statement-breakpoint
CREATE INDEX "messages_session_created_idx" ON "allov"."messages" USING btree ("session_id","created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "messages_workspace_created_idx" ON "allov"."messages" USING btree ("workspace_id","created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "messages_session_chat_idx" ON "allov"."messages" USING btree ("session_id","chat_id","created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "messages_queued_idx" ON "allov"."messages" USING btree ("session_id","created_at") WHERE "status" = 'queued' AND "direction" = 'outbound';
--> statement-breakpoint
CREATE UNIQUE INDEX "messages_provider_id_idx" ON "allov"."messages" USING btree ("session_id","direction","provider_message_id") WHERE "provider_message_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "messages_idempotency_idx" ON "allov"."messages" USING btree ("workspace_id","idempotency_key") WHERE "idempotency_key" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "messages_created_idx" ON "allov"."messages" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "webhook_endpoints_workspace_idx" ON "allov"."webhook_endpoints" USING btree ("workspace_id");
--> statement-breakpoint
CREATE INDEX "webhook_deliveries_due_idx" ON "allov"."webhook_deliveries" USING btree ("next_attempt_at") WHERE "status" = 'pending';
--> statement-breakpoint
CREATE INDEX "webhook_deliveries_workspace_idx" ON "allov"."webhook_deliveries" USING btree ("workspace_id","created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "webhook_deliveries_endpoint_idx" ON "allov"."webhook_deliveries" USING btree ("endpoint_id","created_at" DESC NULLS LAST);
