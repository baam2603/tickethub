CREATE TABLE IF NOT EXISTS "platform_fee_settings" (
	"id" varchar(32) PRIMARY KEY DEFAULT 'default' NOT NULL,
	"default_platform_fee_rate_bps" integer DEFAULT 500 NOT NULL,
	"default_gateway_fee_rate_bps" integer DEFAULT 150 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organizer_profiles" ADD COLUMN IF NOT EXISTS "custom_platform_fee_rate_bps" integer;--> statement-breakpoint
ALTER TABLE "organizer_profiles" ADD COLUMN IF NOT EXISTS "custom_gateway_fee_rate_bps" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "platform_fee_rate_bps" integer DEFAULT 500 NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "gateway_fee_rate_bps" integer DEFAULT 150 NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN IF NOT EXISTS "platform_fee_rate_bps" integer DEFAULT 500 NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN IF NOT EXISTS "gateway_fee_rate_bps" integer DEFAULT 150 NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "platform_fee_settings" ADD CONSTRAINT "platform_fee_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
INSERT INTO "platform_fee_settings" ("id", "default_platform_fee_rate_bps", "default_gateway_fee_rate_bps")
VALUES ('default', 500, 150)
ON CONFLICT ("id") DO NOTHING;
