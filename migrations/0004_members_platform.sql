CREATE TABLE "allov"."member_accounts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"password_changed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "allov"."member_accounts" ADD CONSTRAINT "member_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "allov"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."member_accounts" ADD CONSTRAINT "member_accounts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "allov"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "allov"."flow_last_runs" (
	"flow_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"last_at" timestamp with time zone NOT NULL,
	"last_status" text NOT NULL,
	"last_message" text,
	"failed_at" timestamp with time zone,
	"failed_message" text
);
--> statement-breakpoint
ALTER TABLE "allov"."flow_last_runs" ADD CONSTRAINT "flow_last_runs_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_last_runs" ADD CONSTRAINT "flow_last_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "flow_last_runs_workspace_idx" ON "allov"."flow_last_runs" USING btree ("workspace_id","failed_at");
--> statement-breakpoint
CREATE TABLE "allov"."flow_watchers" (
	"flow_id" uuid PRIMARY KEY NOT NULL,
	"until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "allov"."flow_watchers" ADD CONSTRAINT "flow_watchers_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "allov"."flow_progress" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"flow_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"state" text DEFAULT 'running' NOT NULL,
	"reason" text,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "allov"."flow_progress" ADD CONSTRAINT "flow_progress_flow_id_flows_id_fk" FOREIGN KEY ("flow_id") REFERENCES "allov"."flows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."flow_progress" ADD CONSTRAINT "flow_progress_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "flow_progress_flow_idx" ON "allov"."flow_progress" USING btree ("flow_id","updated_at");
