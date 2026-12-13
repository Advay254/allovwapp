ALTER TABLE "allov"."flow_executions" ADD COLUMN IF NOT EXISTS "run_id" text;
--> statement-breakpoint
ALTER TABLE "allov"."flow_executions" ADD COLUMN IF NOT EXISTS "source_run_id" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "flow_executions_run_idx" ON "allov"."flow_executions" USING btree ("workspace_id","run_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "flow_executions_source_run_idx" ON "allov"."flow_executions" USING btree ("workspace_id","source_run_id");
