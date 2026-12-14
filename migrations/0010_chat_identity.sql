ALTER TABLE "allov"."messages" ADD COLUMN IF NOT EXISTS "sender_name" text;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN IF NOT EXISTS "quoted" jsonb;
--> statement-breakpoint
ALTER TABLE "allov"."chats" ADD COLUMN IF NOT EXISTS "member_count" integer;
--> statement-breakpoint
ALTER TABLE "allov"."chats" ADD COLUMN IF NOT EXISTS "info_checked_at" timestamp with time zone;
