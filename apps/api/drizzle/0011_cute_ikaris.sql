CREATE TABLE "event_promotions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"organizer_id" uuid NOT NULL,
	"placement" varchar(32) NOT NULL,
	"duration_days" integer NOT NULL,
	"base_price_vnd" integer NOT NULL,
	"surge_multiplier_bps" integer NOT NULL,
	"dynamic_floor_per_day_vnd" integer NOT NULL,
	"bid_per_day_vnd" integer NOT NULL,
	"total_amount_vnd" integer NOT NULL,
	"pending_boost_bid_per_day_vnd" integer,
	"pending_boost_amount_vnd" integer,
	"is_pinned_top" boolean DEFAULT false NOT NULL,
	"status" varchar(32) DEFAULT 'PENDING_PAYMENT' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"vnpay_txn_ref" varchar(100) NOT NULL,
	"vnpay_transaction_no" varchar(100),
	"quote_expires_at" timestamp with time zone NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_promotions_vnpay_txn_ref_unique" UNIQUE("vnpay_txn_ref")
);
--> statement-breakpoint
ALTER TABLE "event_promotions" ADD CONSTRAINT "event_promotions_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_promotions" ADD CONSTRAINT "event_promotions_organizer_id_organizer_profiles_id_fk" FOREIGN KEY ("organizer_id") REFERENCES "public"."organizer_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_event_promotions_placement_status_window" ON "event_promotions" USING btree ("placement","status","starts_at","ends_at");--> statement-breakpoint
CREATE INDEX "idx_event_promotions_event_id" ON "event_promotions" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "idx_event_promotions_organizer_id" ON "event_promotions" USING btree ("organizer_id");