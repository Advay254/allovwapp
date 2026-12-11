CREATE TABLE "allov"."contacts" (
	"session_id" uuid NOT NULL,
	"canonical_id" text NOT NULL,
	"workspace_id" uuid NOT NULL,
	"phone" text,
	"lid" text,
	"saved_name" text,
	"push_name" text,
	"group_subject" text,
	"group_member_count" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contacts_session_id_canonical_id_pk" PRIMARY KEY("session_id","canonical_id")
);
--> statement-breakpoint
ALTER TABLE "allov"."contacts" ADD CONSTRAINT "contacts_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "allov"."sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "allov"."contacts" ADD CONSTRAINT "contacts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "allov"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "contacts_session_lid_idx" ON "allov"."contacts" USING btree ("session_id","lid");
--> statement-breakpoint
CREATE INDEX "contacts_updated_idx" ON "allov"."contacts" USING btree ("updated_at");
--> statement-breakpoint
INSERT INTO "allov"."contacts" ("session_id","canonical_id","workspace_id","phone","saved_name","updated_at")
SELECT "session_id","jid","workspace_id",
	CASE WHEN "jid" LIKE '%@s.whatsapp.net' THEN split_part("jid",'@',1) END,
	"name","seen_at"
FROM "allov"."session_contacts"
ON CONFLICT DO NOTHING;
