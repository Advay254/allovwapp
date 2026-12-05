CREATE TABLE "allov"."flows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"scope" text DEFAULT 'all' NOT NULL,
	"session_id" uuid,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	"published_at" timestamp with time zone,
	"version" integer DEFAULT 0 NOT NULL,
	"trigger_type" text,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"webhook_token_hash" text,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "allov"."flow_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"flow_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"trigger_label" text DEFAULT '' NOT NULL,
	"session_id" uuid,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	"error_message" text,
	"detail" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "allov"."flow_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"flow_id" uuid NOT NULL,
	"instance_id" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"heartbeat_at" timestamp with time zone NOT NULL,
	"wait_chat_id" text,
	"wait_node_id" text,
	"wait_expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "allov"."flow_jobs" (
	"seq" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "allov"."flow_jobs_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"workspace_id" uuid NOT NULL,
	"flow_id" uuid NOT NULL,
	"dedupe_key" text NOT NULL,
	"session_id" uuid,
	"chat_key" text,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_at" timestamp with time zone,
	"claimed_by" text
);
--> statement-breakpoint
CREATE TABLE "allov"."flow_memory" (
	"workspace_id" uuid NOT NULL,
	"owner" text NOT NULL,
	"namespace" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"session_id" uuid,
	"flow_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flow_memory_workspace_id_owner_namespace_key_pk" PRIMARY KEY("workspace_id","owner","namespace","key")
);
--> statement-breakpoint
CREATE TABLE "allov"."flow_metrics_hourly" (
	"workspace_id" uuid NOT NULL,
	"flow_id" uuid NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"started" integer DEFAULT 0 NOT NULL,
	"succeeded" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"timed_out" integer DEFAULT 0 NOT NULL,
	"reports_sent" integer DEFAULT 0 NOT NULL,
	"reports_failed" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "flow_metrics_hourly_flow_id_hour_pk" PRIMARY KEY("flow_id","hour")
);
--> statement-breakpoint
ALTER TABLE "allov"."flows" ADD CONSTRAINT "flows_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flows" ADD CONSTRAINT "flows_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_executions" ADD CONSTRAINT "flow_executions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_executions" ADD CONSTRAINT "flow_executions_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_runs" ADD CONSTRAINT "flow_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_runs" ADD CONSTRAINT "flow_runs_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_jobs" ADD CONSTRAINT "flow_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_jobs" ADD CONSTRAINT "flow_jobs_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_memory" ADD CONSTRAINT "flow_memory_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_memory" ADD CONSTRAINT "flow_memory_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_memory" ADD CONSTRAINT "flow_memory_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_metrics_hourly" ADD CONSTRAINT "flow_metrics_hourly_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_metrics_hourly" ADD CONSTRAINT "flow_metrics_hourly_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "flows_workspace_idx" ON "allov"."flows" USING btree ("workspace_id","archived_at");
--> statement-breakpoint
CREATE INDEX "flows_published_idx" ON "allov"."flows" USING btree ("workspace_id","trigger_type");
--> statement-breakpoint
CREATE INDEX "flow_executions_flow_idx" ON "allov"."flow_executions" USING btree ("flow_id","kind","started_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX "flow_runs_flow_idx" ON "allov"."flow_runs" USING btree ("flow_id");
--> statement-breakpoint
CREATE INDEX "flow_runs_heartbeat_idx" ON "allov"."flow_runs" USING btree ("heartbeat_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "flow_jobs_dedupe_idx" ON "allov"."flow_jobs" USING btree ("flow_id","dedupe_key");
--> statement-breakpoint
CREATE INDEX "flow_jobs_claim_idx" ON "allov"."flow_jobs" USING btree ("claimed_at","seq");
--> statement-breakpoint
CREATE INDEX "flow_memory_expires_idx" ON "allov"."flow_memory" USING btree ("expires_at");
--> statement-breakpoint
CREATE INDEX "flow_metrics_workspace_hour_idx" ON "allov"."flow_metrics_hourly" USING btree ("workspace_id","hour");
