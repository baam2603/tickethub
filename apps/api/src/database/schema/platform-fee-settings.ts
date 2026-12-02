import {
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./users";

export const platformFeeSettings = pgTable("platform_fee_settings", {
  id: varchar("id", { length: 32 }).primaryKey().default("default"),
  defaultPlatformFeeRateBps: integer("default_platform_fee_rate_bps")
    .notNull()
    .default(500),
  defaultGatewayFeeRateBps: integer("default_gateway_fee_rate_bps")
    .notNull()
    .default(150),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
