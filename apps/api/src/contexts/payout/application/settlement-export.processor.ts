import { PayoutDomainError, payoutErrors } from "../domain/payout.errors";
import type {
  SettlementExportRepository,
  SettlementReportReader,
  SpreadsheetWriter,
} from "../domain/payout.ports";
import {
  EXPORT_ATTEMPTS,
  exportRetryDelaySeconds,
  MAX_EXPORT_BYTES,
  MAX_EXPORT_ROWS,
} from "../domain/settlement-report";
import { renderReport } from "./settlement-reports.service";

export class SettlementExportProcessor {
  constructor(
    private readonly reader: SettlementReportReader,
    private readonly exports: SettlementExportRepository,
    private readonly spreadsheets: SpreadsheetWriter,
  ) {}

  /** Tạo tệp cho một tác vụ đến hạn; false khi không có tác vụ nào. */
  async process(): Promise<boolean> {
    const job = await this.exports.claim(EXPORT_ATTEMPTS);
    if (!job) return false;
    try {
      const rows = await this.reader.read(job.query, {
        background: true,
        limit: MAX_EXPORT_ROWS + 1,
      });
      if (rows.length > MAX_EXPORT_ROWS) throw payoutErrors.reportTooLarge();
      const content = await renderReport(
        this.spreadsheets,
        rows,
        job.query.format,
      );
      if (content.length > MAX_EXPORT_BYTES)
        throw payoutErrors.reportFileTooLarge();
      await this.exports.complete(job, content);
    } catch (error) {
      // Báo cáo quá lớn thì thử lại cũng vô ích.
      const permanent =
        error instanceof PayoutDomainError && error.kind === "UNPROCESSABLE";
      await this.exports.fail(job, {
        final: permanent || job.attempts + 1 >= EXPORT_ATTEMPTS,
        errorCode: permanent ? error.code : "REPORT_EXPORT_FAILED",
        delaySeconds: exportRetryDelaySeconds(job.attempts),
      });
    }
    return true;
  }

  cleanup() {
    return this.exports.cleanup();
  }
}
