import { sql } from "drizzle-orm";
import { db } from "../../../database/db";
import type { Page, ReportPeriod } from "../domain/operations.schemas";
import { reportFactsWhere } from "./report-data";

export async function readVoucherBreakdown(
  eventId: string,
  organizerId: string,
  filter: ReportPeriod & Page,
) {
  const where = reportFactsWhere(eventId, organizerId, filter);
  return Array.from(
    await db.execute(sql`
    select voucher_code as "voucherCode",count(distinct order_id) filter(where source='PAYMENT')::bigint as "paidOrders",
      sum(gross_revenue)::numeric as "grossRevenue",sum(discount_amount)::numeric as "discountAmount",
      sum(paid_revenue)::numeric as "paidRevenue",sum(total_refunded_amount)::numeric as "refundedAmount",
      sum(net_revenue)::numeric as "netRevenue",sum(total_sold_tickets)::bigint as "validTickets",
      max(refreshed_at) as "refreshedAt"
    from mv_event_report_facts where ${where}
    group by voucher_code order by voucher_code nulls first
    limit ${filter.limit + 1} offset ${(filter.page - 1) * filter.limit}
  `),
  );
}
