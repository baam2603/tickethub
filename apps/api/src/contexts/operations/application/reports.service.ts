import { operationsErrors } from "../domain/operations.errors";
import type {
  ExportFiles,
  ExportRepository,
  ReportCache,
  ReportReader,
} from "../domain/operations.ports";
import type { Page, ReportPeriod } from "../domain/operations.schemas";
import type { ExportFormat, StoredExportJob } from "../domain/report.models";
import {
  buildReport,
  EXPORT_QUEUE_LIMIT,
  MAX_REPORT_ROWS,
  reportCacheKey,
  type Report,
} from "../domain/report-rules";
import type { OrganizerGuard } from "./organizer-guard";

const effective = (job: StoredExportJob) => ({
  ...job,
  status: job.expired ? "EXPIRED" : job.status,
});

export class ReportsService {
  constructor(
    private readonly guard: OrganizerGuard,
    private readonly reader: ReportReader,
    private readonly cache: ReportCache,
    private readonly exports: ExportRepository,
    private readonly files: ExportFiles,
  ) {}

  async report(
    userId: string,
    eventId: string,
    period: ReportPeriod = {},
  ): Promise<Report> {
    const organizerId = await this.guard.reportEvent(
      userId,
      eventId,
      period.ticketTypeId,
    );
    const key = reportCacheKey(organizerId, eventId, period);
    const cached = await this.cache.get(key);
    if (cached) return JSON.parse(cached) as Report;
    const read = () =>
      this.reader.read(eventId, organizerId, period, MAX_REPORT_ROWS);
    let snapshot = await read();
    // Sự kiện chưa có trong view: làm mới ngay thay vì chờ chu kỳ kế tiếp.
    if (!snapshot.summary && (await this.reader.refresh()))
      snapshot = await read();
    // Quá nhiều dòng thì bỏ hẳn phần chi tiết (không cắt dở), số tổng vẫn đúng.
    const salesTooLarge = snapshot.sales.length > MAX_REPORT_ROWS;
    const result = {
      ...buildReport(
        salesTooLarge ? { ...snapshot, sales: [] } : snapshot,
        period,
        MAX_REPORT_ROWS,
      ),
      salesTooLarge,
    };
    await this.cache.set(key, JSON.stringify(result));
    return result;
  }

  async vouchers(userId: string, eventId: string, filter: Page & ReportPeriod) {
    const organizerId = await this.guard.reportEvent(
      userId,
      eventId,
      filter.ticketTypeId,
    );
    return this.reader.vouchers(eventId, organizerId, filter);
  }

  async checkinSummary(userId: string, eventId: string) {
    await this.guard.event(userId, eventId);
    return this.reader.checkinSummary(eventId);
  }

  async history(userId: string, eventId: string, page: Page) {
    await this.guard.event(userId, eventId);
    return this.reader.checkinHistory(eventId, page);
  }

  async createExport(
    userId: string,
    eventId: string,
    format: ExportFormat,
    period: ReportPeriod = {},
  ) {
    const organizerId = await this.guard.reportEvent(
      userId,
      eventId,
      period.ticketTypeId,
    );
    const job = await this.exports.create(
      { requestedBy: userId, organizerId, eventId, format, period },
      EXPORT_QUEUE_LIMIT,
    );
    if (!job) throw operationsErrors.exportQueueLimit();
    return job;
  }

  async listExports(userId: string, eventId: string, page: Page) {
    const organizerId = await this.guard.event(userId, eventId);
    const jobs = await this.exports.list(userId, organizerId, eventId, page);
    return jobs.map(effective);
  }

  async exportStatus(userId: string, eventId: string, exportId: string) {
    const organizerId = await this.guard.event(userId, eventId);
    const job = await this.exports.find(exportId);
    if (
      !job ||
      job.eventId !== eventId ||
      job.organizerId !== organizerId ||
      job.requestedBy !== userId
    )
      throw operationsErrors.exportNotFound();
    return effective(job);
  }

  async download(userId: string, eventId: string, exportId: string) {
    const job = await this.exportStatus(userId, eventId, exportId);
    if (job.status === "EXPIRED") throw operationsErrors.exportExpired();
    if (job.status !== "COMPLETED" || !job.fileName)
      throw operationsErrors.exportNotReady();
    return { ...job, filePath: this.files.path(job.fileName) };
  }
}
