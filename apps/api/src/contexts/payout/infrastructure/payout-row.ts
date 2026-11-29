import { payouts } from "../../../database/schema";
import type { Payout } from "../domain/payout.models";

export function toPayout(row: typeof payouts.$inferSelect): Payout {
  return {
    ...row,
    totalRevenue: Number(row.totalRevenue),
    platformFee: Number(row.platformFee),
    gatewayFee: Number(row.gatewayFee),
    refundDeduction: Number(row.refundDeduction),
    netPayout: Number(row.netPayout),
  };
}
