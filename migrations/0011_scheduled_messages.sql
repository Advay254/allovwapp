CREATE TABLE "allov"."scheduled_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" uuid NOT NULL,
  "session_id" uuid NOT NULL,
  "chat_id" text NOT NULL,
  "text" text NOT NULL,
  "run_at" timestamptz NOT NULL,
  "state" text NOT NULL DEFAULT 'scheduled',
  "failure" text,
  "message_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "scheduled_messages_due" ON "allov"."scheduled_messages" ("state", "run_at");
