ALTER TABLE "allov"."messages" ADD COLUMN "media_key" text;
--> statement-breakpoint
ALTER TABLE "allov"."messages" ADD COLUMN "media_note" text;
--> statement-breakpoint
CREATE INDEX "messages_media_key_idx" ON "allov"."messages" USING btree ("workspace_id","created_at") WHERE "allov"."messages"."media_key" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "allov"."flows" ADD COLUMN "created_via" text;
--> statement-breakpoint
ALTER TABLE "allov"."view_once_captures" ADD COLUMN "failure" text;
