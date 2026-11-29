import { and, desc, eq, sql } from "drizzle-orm";
import type { ReconciliationQueryDto } from "@tickethub/shared";
import { db } from "../../../database/db";
import { reconciliationCases } from "../../../database/schema";
import type { ReconciliationReader } from "../domain/payout.ports";
import type { ReconciliationItem } from "../domain/reconciliation-items";

export class DrizzleReconciliationReader implements ReconciliationReader {
  async read(query: ReconciliationQueryDto) {
    const { page, limit, eventId, status } = query;
    const scope = eventId ? sql`WHERE report.event_id = ${eventId}` : sql``;
    const filter =
      status !== "ALL"
        ? sql`WHERE item->>'reconciliationStatus' = ${status}`
        : sql``;
    const [result] = await db.execute<{
      summary: {
        totalTransactions: number;
        totalOrderAmount: number;
        totalPaidAmount: number;
        totalRefundedAmount: number;
        matchedCount: number;
        mismatchedCount: number;
      };
      items: ReconciliationItem[];
      total: number;
      report: {
        sourceHash: string;
        reconciledAt: string;
        discrepancyCount: number;
      } | null;
    }>(sql`
      WITH scoped AS (
        SELECT report.* FROM reconciliation_reports report ${scope}
      ), entries AS (
        SELECT scoped.event_id, scoped.reconciled_at, expanded.item, expanded.ordinality
        FROM scoped CROSS JOIN LATERAL jsonb_array_elements(scoped.items)
          WITH ORDINALITY AS expanded(item, ordinality)
      ), filtered AS (
        SELECT * FROM entries ${filter}
      ), paged AS (
        SELECT * FROM filtered ORDER BY reconciled_at DESC, event_id, ordinality
        LIMIT ${limit} OFFSET ${(page - 1) * limit}
      )
      SELECT
        (SELECT jsonb_build_object(
          'totalTransactions', count(*),
          'totalOrderAmount', coalesce(sum((item->>'orderAmount')::numeric), 0),
          'totalPaidAmount', coalesce(sum((item->>'paidAmount')::numeric), 0),
          'totalRefundedAmount', coalesce(sum((item->>'refundedAmount')::numeric), 0),
          'matchedCount', count(*) FILTER (WHERE item->>'reconciliationStatus' = 'MATCHED'),
          'mismatchedCount', count(*) FILTER (WHERE item->>'reconciliationStatus' <> 'MATCHED')
        ) FROM entries) AS summary,
        (SELECT coalesce(jsonb_agg(item ORDER BY reconciled_at DESC, event_id, ordinality), '[]'::jsonb) FROM paged) AS items,
        (SELECT count(*)::int FROM filtered) AS total,
        (SELECT jsonb_build_object('sourceHash', source_hash, 'reconciledAt', reconciled_at, 'discrepancyCount', discrepancy_count)
         FROM scoped WHERE ${eventId !== undefined} LIMIT 1) AS report
    `);
    return result!;
  }

  async listCases(eventId: string, page: number, limit: number) {
    const cases = await db
      .select({
        id: reconciliationCases.id,
        eventId: reconciliationCases.eventId,
        sourceHash: reconciliationCases.sourceHash,
        openedAt: reconciliationCases.openedAt,
        resolvedAt: reconciliationCases.resolvedAt,
        resolvedBy: reconciliationCases.resolvedBy,
        resolution: reconciliationCases.resolution,
        discrepancyCount: sql<number>`jsonb_array_length(${reconciliationCases.discrepancies})`,
      })
      .from(reconciliationCases)
      .where(eq(reconciliationCases.eventId, eventId))
      .orderBy(desc(reconciliationCases.openedAt), desc(reconciliationCases.id))
      .limit(limit + 1)
      .offset((page - 1) * limit);
    return cases;
  }

  async listCaseItems(
    eventId: string,
    caseId: string,
    page: number,
    limit: number,
  ) {
    const [investigation] = await db
      .select({ id: reconciliationCases.id })
      .from(reconciliationCases)
      .where(
        and(
          eq(reconciliationCases.id, caseId),
          eq(reconciliationCases.eventId, eventId),
        ),
      );
    if (!investigation) return null;
    const items = await db.execute<{ item: ReconciliationItem }>(sql`
      SELECT item
      FROM reconciliation_cases
      CROSS JOIN LATERAL jsonb_array_elements(discrepancies) WITH ORDINALITY AS evidence(item, position)
      WHERE event_id = ${eventId} AND id = ${caseId}
      ORDER BY position LIMIT ${limit + 1} OFFSET ${(page - 1) * limit}
    `);
    return items.map(({ item }) => item);
  }
}
