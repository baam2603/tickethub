import { desc, eq, sql } from "drizzle-orm";
import { db } from "../../../database/db";
import { gateCheckinLogs } from "../../../database/schema";
import type { ReportReader } from "../domain/operations.ports";
import type { Page, ReportPeriod } from "../domain/operations.schemas";
import type {
  EventFeeRatesSnapshot,
  LatestPayoutSnapshot,
  PayoutFees,
} from "../domain/report.models";
import { readCheckinSummary } from "./checkin-summary";

export async function refreshReportViews() {
  return db.transaction(
    async (tx) => {
      const [lock] = await tx.execute<{ locked: boolean }>(
        sql`select pg_try_advisory_xact_lock(784125) as locked`,
      );
      if (!lock?.locked) return false;
      await tx.execute(
        sql`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_event_sales_summary`,
      );
      await tx.execute(
        sql`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_event_ticket_sales`,
      );
      await tx.execute(
        sql`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_event_report_daily`,
      );
      await tx.execute(
        sql`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_event_report_facts`,
      );
      return true;
    },
    { isolationLevel: "repeatable read" },
  );
}
async function readSnapshot(
  eventId: string,
  organizerId: string,
  period: ReportPeriod = {},
  maxRows: number,
) {
  return db.transaction(
    async (tx) => {
      const isFiltered = Boolean(
        period.fromDate || period.ticketTypeId || period.voucherCode,
      );
      const [summary] = await tx.execute(
        isFiltered
          ? sql`
        select s.event_id,s.organizer_id,s.title,
          a.total_sold_tickets,a.total_checked_in_tickets,a.total_cancelled_tickets,
          a.gross_revenue,a.paid_revenue,a.total_refunded_amount,a.net_revenue,
          case when a.total_sold_tickets=0 then 0 else
            round(a.total_checked_in_tickets::numeric*100/a.total_sold_tickets,2) end as checkin_percentage,
          s.refreshed_at
        from mv_event_sales_summary s cross join lateral (
          select coalesce(sum(total_sold_tickets),0)::bigint as total_sold_tickets,
            coalesce(sum(total_checked_in_tickets),0)::bigint as total_checked_in_tickets,
            coalesce(sum(total_cancelled_tickets),0)::bigint as total_cancelled_tickets,
            coalesce(sum(gross_revenue),0)::numeric as gross_revenue,
            coalesce(sum(paid_revenue),0)::numeric as paid_revenue,
            coalesce(sum(total_refunded_amount),0)::numeric as total_refunded_amount,
            coalesce(sum(net_revenue),0)::numeric as net_revenue
          from ${period.ticketTypeId || period.voucherCode ? sql`mv_event_report_facts` : sql`mv_event_report_daily`} where event_id=s.event_id and organizer_id=s.organizer_id
            ${period.fromDate ? sql`and report_date >= ${period.fromDate}::date and report_date <= ${period.toDate}::date` : sql``}
            ${period.ticketTypeId ? sql`and ticket_type_id=${period.ticketTypeId}` : sql``}
            ${period.voucherCode ? sql`and voucher_code=${period.voucherCode}` : sql``}
        ) a where s.event_id=${eventId} and s.organizer_id=${organizerId}`
          : sql`select * from mv_event_sales_summary where event_id=${eventId} and organizer_id=${organizerId}`,
      );
      const sales = await tx.execute(sql`
        select event_id,organizer_id,ticket_type_id,ticket_type_name,to_char(report_date,'YYYY-MM-DD') as sale_date,
          sum(total_sold_tickets)::bigint as total_sold_tickets,
          sum(total_checked_in_tickets)::bigint as total_checked_in_tickets,
          sum(paid_revenue)::numeric as paid_revenue,max(refreshed_at) as refreshed_at
        from mv_event_report_facts where ${reportFactsWhere(eventId, organizerId, period)} and source='PAYMENT'
          and ticket_type_id is not null
        group by event_id,organizer_id,ticket_type_id,ticket_type_name,report_date
        order by report_date,ticket_type_id limit ${maxRows + 1}`);
      const payouts =
        summary && !isFiltered
          ? await tx.execute<PayoutFees & Record<string, unknown>>(sql`
          SELECT platform_fee::text AS "platformFee", gateway_fee::text AS "gatewayFee",
            net_payout::text AS "netPayout"
          FROM payouts
          WHERE event_id = ${eventId} AND organizer_id = ${organizerId} AND status = 'PAID_OUT'
          LIMIT 2
        `)
          : [];
      const [eventFeeRow] =
        summary && !isFiltered
          ? await tx.execute<EventFeeRatesSnapshot & Record<string, unknown>>(
              sql`
          SELECT platform_fee_rate_bps::int AS "platformFeeRateBps",
            gateway_fee_rate_bps::int AS "gatewayFeeRateBps"
          FROM events
          WHERE id = ${eventId} AND organizer_id = ${organizerId}
          LIMIT 1
        `,
            )
          : [];
      const [latestPayoutRow] =
        summary && !isFiltered
          ? await tx.execute<LatestPayoutSnapshot & Record<string, unknown>>(
              sql`
          SELECT status,
            platform_fee::text AS "platformFee",
            gateway_fee::text AS "gatewayFee",
            net_payout::text AS "netPayout",
            platform_fee_rate_bps::int AS "platformFeeRateBps",
            gateway_fee_rate_bps::int AS "gatewayFeeRateBps"
          FROM payouts
          WHERE event_id = ${eventId} AND organizer_id = ${organizerId}
          ORDER BY updated_at DESC
          LIMIT 1
        `,
            )
          : [];
      return {
        summary: summary ?? null,
        sales: Array.from(sales),
        payouts: Array.from(payouts),
        eventFeeRates: eventFeeRow ?? null,
        latestPayout: latestPayoutRow ?? null,
      };
    },
    { isolationLevel: "repeatable read" },
  );
}

async function readVouchers(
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

function reportFactsWhere(
  eventId: string,
  organizerId: string,
  period: ReportPeriod,
) {
  return sql`event_id=${eventId} and organizer_id=${organizerId}
    ${period.fromDate ? sql`and report_date >= ${period.fromDate}::date and report_date <= ${period.toDate}::date` : sql``}
    ${period.ticketTypeId ? sql`and ticket_type_id=${period.ticketTypeId}` : sql``}
    ${period.voucherCode ? sql`and voucher_code=${period.voucherCode}` : sql``}`;
}

export class DrizzleReportReader implements ReportReader {
  read = readSnapshot;
  vouchers = readVouchers;
  checkinSummary = readCheckinSummary;
  refresh = refreshReportViews;

  checkinHistory(eventId: string, page: Page) {
    return db
      .select()
      .from(gateCheckinLogs)
      .where(eq(gateCheckinLogs.eventId, eventId))
      .orderBy(desc(gateCheckinLogs.checkedInAt), desc(gateCheckinLogs.id))
      .limit(page.limit + 1)
      .offset((page.page - 1) * page.limit);
  }
}
