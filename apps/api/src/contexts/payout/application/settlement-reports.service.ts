import { payoutErrors } from "../domain/payout.errors";
import type {
  SettlementExportRepository,
  SettlementReportReader,
  SpreadsheetWriter,
} from "../domain/payout.ports";
import {
  EXPORT_QUEUE_LIMIT,
  MAX_SYNC_ROWS,
  REPORT_COLUMNS,
  reportValues,
  toSettlementCsv,
  type AdminSettlementExportQuery,
  type ReportQuery,
  type SettlementReportRow,
} from "../domain/settlement-report";

export function renderReport(
  spreadsheets: SpreadsheetWriter,
  rows: SettlementReportRow[],
  format: AdminSettlementExportQuery["format"],
): Promise<Buffer> {
  if (format === "csv")
    return Promise.resolve(Buffer.from(toSettlementCsv(rows)));
  return spreadsheets.xlsx("UC11", [REPORT_COLUMNS, ...rows.map(reportValues)]);
}

/** Báo cáo UC11 của Quản trị viên và hàng đợi xuất tệp. */
export class SettlementReports {
  constructor(
    private readonly reader: SettlementReportReader,
    private readonly exports: SettlementExportRepository,
    private readonly spreadsheets: SpreadsheetWriter,
  ) {}

  async read(query: ReportQuery) {
    const rows = await this.reader.read(query, {
      background: false,
      limit: MAX_SYNC_ROWS + 1,
    });
    if (rows.length > MAX_SYNC_ROWS) throw payoutErrors.reportNeedsExport();
    return rows;
  }

  render(
    rows: SettlementReportRow[],
    format: AdminSettlementExportQuery["format"],
  ) {
    return renderReport(this.spreadsheets, rows, format);
  }

  async enqueue(adminId: string, query: AdminSettlementExportQuery) {
    const job = await this.exports.create(adminId, query, EXPORT_QUEUE_LIMIT);
    if (job === "NOT_ADMIN") throw payoutErrors.adminNotFound();
    if (job === "QUEUE_FULL") throw payoutErrors.exportQueueLimit();
    return job;
  }

  async list(adminId: string, page: number, limit: number) {
    const rows = await this.exports.list(adminId, page, limit);
    return {
      items: rows.slice(0, limit),
      meta: { page, limit, hasMore: rows.length > limit },
    };
  }

  /** Chỉ người tạo tải được tệp của mình. */
  async download(adminId: string, id: string) {
    const job = await this.exports.find(adminId, id);
    if (!job) throw payoutErrors.exportNotFound();
    if (job.expired) throw payoutErrors.exportExpired();
    if (job.status !== "COMPLETED" || !job.content)
      throw payoutErrors.exportNotReady();
    return { bytes: job.content, format: job.query.format };
  }
}
