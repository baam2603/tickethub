import type { ReconciliationQueryDto } from "@tickethub/shared";
import { payoutErrors } from "../domain/payout.errors";
import type { ReconciliationReader } from "../domain/payout.ports";

const paged = <T>(rows: T[], page: number, limit: number) => ({
  items: rows.slice(0, limit),
  meta: { page, limit, hasMore: rows.length > limit },
});

export class ReconciliationQueries {
  constructor(private readonly reader: ReconciliationReader) {}

  async getReconciliations(query: ReconciliationQueryDto) {
    const { total, ...data } = await this.reader.read(query);
    const { page, limit } = query;
    return {
      ...data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  async getInvestigations(eventId: string, page: number, limit: number) {
    return paged(
      await this.reader.listCases(eventId, page, limit),
      page,
      limit,
    );
  }

  async getInvestigationItems(
    eventId: string,
    caseId: string,
    page: number,
    limit: number,
  ) {
    const items = await this.reader.listCaseItems(eventId, caseId, page, limit);
    if (!items) throw payoutErrors.investigationNotFound();
    return paged(items, page, limit);
  }
}
