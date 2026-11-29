import { sql } from "drizzle-orm";
import { db } from "../../../database/db";
import { payoutErrors } from "../domain/payout.errors";
import type { SettlementReportReader } from "../domain/payout.ports";
import type {
  ReportQuery,
  SettlementReportRow,
} from "../domain/settlement-report";

export class DrizzleSettlementReportReader implements SettlementReportReader {
  async refresh() {
    await db.execute(
      sql`REFRESH MATERIALIZED VIEW CONCURRENTLY mv_admin_settlement_daily`,
    );
  }

  async read(
    query: ReportQuery,
    { background, limit }: { background: boolean; limit: number },
  ) {
    const grouping = {
      day: sql`to_char(report_date, 'YYYY-MM-DD')`,
      category: sql`category`,
      city: sql`city`,
      organizer: sql`organizer_id::text`,
      provider: sql`provider`,
    }[query.groupBy];
    try {
      return await db.transaction(async (tx) => {
        await tx.execute(
          background
            ? sql`SET LOCAL statement_timeout = '60s'`
            : sql`SET LOCAL statement_timeout = '5s'`,
        );
        const items = Array.from(
          await tx.execute<SettlementReportRow>(sql`
    WITH facts AS (
      SELECT report_date, organizer_id, category, city, provider,
        paid_revenue, total_refunded_amount, net_revenue, refreshed_at
      FROM mv_admin_settlement_daily
      WHERE report_date BETWEEN ${query.fromDate}::date AND ${query.toDate}::date
        ${query.category ? sql`AND category = ${query.category}` : sql``}
        ${query.city ? sql`AND city = ${query.city}` : sql``}
        ${query.organizerId ? sql`AND organizer_id = ${query.organizerId}` : sql``}
    )
    SELECT ${grouping} AS "groupKey", sum(paid_revenue)::text AS "paidRevenue",
      sum(total_refunded_amount)::text AS "refundedAmount",
      sum(net_revenue)::text AS "netRevenue", max(refreshed_at)::text AS "refreshedAt"
    FROM facts ${query.provider ? sql`WHERE provider = ${query.provider}` : sql``}
    GROUP BY 1 ORDER BY 1 LIMIT ${limit}
  `),
        );
        return items;
      });
    } catch (error) {
      const cause = error instanceof Error ? error.cause : undefined;
      if (
        !background &&
        [error, cause].some(
          (value) =>
            typeof value === "object" &&
            value !== null &&
            "code" in value &&
            value.code === "57014",
        )
      )
        throw payoutErrors.reportNeedsExport();
      throw error;
    }
  }
}
