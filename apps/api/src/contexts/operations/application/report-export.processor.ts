import { OperationsDomainError } from "../domain/operations.errors";
import type {
  ExportFiles,
  ExportRepository,
  ReportReader,
  SpreadsheetWriter,
} from "../domain/operations.ports";
import type { ExportJob } from "../domain/report.models";
import {
  buildReport,
  exportPeriod,
  exportRows,
  MAX_DELIVERY_ATTEMPTS,
  MAX_EXPORT_ROWS,
  retryDelayMs,
  toCsv,
} from "../domain/report-rules";
import type { OrganizerGuard } from "./organizer-guard";

export class ReportExportProcessor {
  constructor(
    private readonly guard: OrganizerGuard,
    private readonly reader: ReportReader,
    private readonly exports: ExportRepository,
    private readonly files: ExportFiles,
    private readonly spreadsheets: SpreadsheetWriter,
  ) {}

  /** Tạo tệp cho một tác vụ đến hạn; false khi không có tác vụ nào. */
  async process(exportId?: string): Promise<boolean> {
    const job = await this.exports.claim(exportId);
    if (!job) return false;
    let written: string | undefined;
    try {
      const data = await this.render(job);
      const name = `${job.id}-${job.attemptId}.${job.format}`;
      await this.files.write(name, data);
      written = name;
      if (!(await this.exports.complete(job, name))) await this.discard(name);
    } catch (error) {
      if (written) await this.discard(written);
      const retryCount = job.retryCount + 1;
      const tooLarge =
        error instanceof OperationsDomainError &&
        error.code === "REPORT_TOO_LARGE";
      await this.exports.fail(job, {
        status:
          tooLarge || retryCount >= MAX_DELIVERY_ATTEMPTS
            ? "FAILED"
            : "PENDING",
        retryCount,
        errorCode: tooLarge ? "REPORT_TOO_LARGE" : "EXPORT_FAILED",
        delayMs: retryDelayMs(retryCount),
      });
    }
    return true;
  }

  /** Dọn tệp thừa không được che mất kết quả của tác vụ. */
  private async discard(name: string) {
    await this.files.remove(name).catch(() => {});
  }

  async cleanup(): Promise<void> {
    for (const job of await this.exports.listExpired()) {
      if (job.fileName) await this.files.remove(job.fileName);
      await this.exports.markExpired(job.id);
    }
  }

  private async render(job: ExportJob): Promise<Buffer> {
    // Quyền của người yêu cầu được kiểm lại ngay trước khi tạo tệp.
    if (
      (await this.guard.event(job.requestedBy, job.eventId)) !== job.organizerId
    )
      throw new Error("REPORT_ACCESS_REVOKED");
    const period = exportPeriod(job);
    const read = () =>
      this.reader.read(job.eventId, job.organizerId, period, MAX_EXPORT_ROWS);
    let snapshot = await read();
    if (!snapshot.summary) {
      await this.reader.refresh();
      snapshot = await read();
    }
    const { summary, sales } = buildReport(snapshot, period, MAX_EXPORT_ROWS);
    if (!summary) throw new Error("REPORT_NOT_REFRESHED");
    const rows = exportRows(summary, sales, job);
    if (job.format === "csv") return Buffer.from(toCsv(rows), "utf8");
    if (job.format === "xlsx") return this.spreadsheets.xlsx(rows);
    throw new Error("INVALID_EXPORT_FORMAT");
  }
}
