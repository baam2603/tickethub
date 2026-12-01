import {
  pgTable,
  uuid,
  varchar,
  integer,
  boolean,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { events } from "./events";
import { organizerProfiles } from "./organizer-profiles";

export const eventPromotions = pgTable(
  "event_promotions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    organizerId: uuid("organizer_id")
      .notNull()
      .references(() => organizerProfiles.id, { onDelete: "cascade" }),
    placement: varchar("placement", { length: 32 }).notNull(),
    durationDays: integer("duration_days").notNull(),
    basePriceVnd: integer("base_price_vnd").notNull(),
    surgeMultiplierBps: integer("surge_multiplier_bps").notNull(),
    dynamicFloorPerDayVnd: integer("dynamic_floor_per_day_vnd").notNull(),
    bidPerDayVnd: integer("bid_per_day_vnd").notNull(),
    totalAmountVnd: integer("total_amount_vnd").notNull(),
    pendingBoostBidPerDayVnd: integer("pending_boost_bid_per_day_vnd"),
    pendingBoostAmountVnd: integer("pending_boost_amount_vnd"),
    isPinnedTop: boolean("is_pinned_top").notNull().default(false),
    status: varchar("status", { length: 32 })
      .notNull()
      .default("PENDING_PAYMENT"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    vnpayTxnRef: varchar("vnpay_txn_ref", { length: 100 }).notNull().unique(),
    vnpayTransactionNo: varchar("vnpay_transaction_no", { length: 100 }),
    quoteExpiresAt: timestamp("quote_expires_at", {
      withTimezone: true,
    }).notNull(),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_event_promotions_placement_status_window").on(
      table.placement,
      table.status,
      table.startsAt,
      table.endsAt,
    ),
    index("idx_event_promotions_event_id").on(table.eventId),
    index("idx_event_promotions_organizer_id").on(table.organizerId),
  ],
);
