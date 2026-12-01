ALTER TABLE "ticket_types" DROP CONSTRAINT IF EXISTS "ticket_types_price_positive";--> statement-breakpoint
ALTER TABLE "ticket_types" DROP CONSTRAINT IF EXISTS "ticket_types_price_non_negative";--> statement-breakpoint
ALTER TABLE "ticket_types" ADD CONSTRAINT "ticket_types_price_non_negative" CHECK ("ticket_types"."price" >= 0);
