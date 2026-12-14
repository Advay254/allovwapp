ALTER TABLE "allov"."scheduled_messages" ADD COLUMN "file_data" text;
--> statement-breakpoint
ALTER TABLE "allov"."scheduled_messages" ADD COLUMN "file_name" text;
--> statement-breakpoint
ALTER TABLE "allov"."scheduled_messages" ADD COLUMN "mimetype" text;
--> statement-breakpoint
ALTER TABLE "allov"."scheduled_messages" ADD COLUMN "file_bytes" integer NOT NULL DEFAULT 0;
