DO $$ BEGIN
 CREATE TYPE "public"."ticket_batch_mode" AS ENUM('dated', 'manual');
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ticket_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"position" integer NOT NULL,
	"sales_start_date" timestamp with time zone,
	"sales_end_date" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "batch_mode" "ticket_batch_mode" DEFAULT 'dated' NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_types" ADD COLUMN IF NOT EXISTS "batch_id" uuid;--> statement-breakpoint
INSERT INTO "ticket_batches" ("event_id", "name", "position", "sales_start_date", "sales_end_date")
SELECT
	grouped."event_id",
	grouped."name",
	row_number() OVER (PARTITION BY grouped."event_id" ORDER BY grouped."first_sale", grouped."first_created"),
	grouped."sales_start_date",
	grouped."sales_end_date"
FROM (
	SELECT
		"event_id",
		COALESCE(NULLIF(trim(split_part("batch", ' - ', 1)), ''), "batch") AS "name",
		min(COALESCE("sales_start_date", "created_at")) AS "first_sale",
		min("created_at") AS "first_created",
		min("sales_start_date") AS "sales_start_date",
		max("sales_end_date") AS "sales_end_date"
	FROM "ticket_types"
	WHERE "batch_id" IS NULL
	GROUP BY "event_id", COALESCE(NULLIF(trim(split_part("batch", ' - ', 1)), ''), "batch")
) AS grouped;--> statement-breakpoint
UPDATE "ticket_types" AS t
SET "batch_id" = b."id"
FROM "ticket_batches" AS b
WHERE t."batch_id" IS NULL
	AND b."event_id" = t."event_id"
	AND b."name" = COALESCE(NULLIF(trim(split_part(t."batch", ' - ', 1)), ''), t."batch");--> statement-breakpoint
ALTER TABLE "ticket_types" ALTER COLUMN "batch_id" SET NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ticket_batches" ADD CONSTRAINT "ticket_batches_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ticket_batches_event_id_idx" ON "ticket_batches" USING btree ("event_id");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ticket_types" ADD CONSTRAINT "ticket_types_batch_id_ticket_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."ticket_batches"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
