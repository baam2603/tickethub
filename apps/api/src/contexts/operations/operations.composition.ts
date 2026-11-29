import type Redis from "ioredis";
import { OrganizerGuard } from "./application/organizer-guard";
import { ReportExportProcessor } from "./application/report-export.processor";
import { ReportNotificationProcessor } from "./application/report-notification.processor";
import { ReportsService } from "./application/reports.service";
import { StaffService } from "./application/staff.service";
import { Argon2PasswordHasher } from "./infrastructure/argon2-password-hasher";
import { DrizzleExportRepository } from "./infrastructure/drizzle-export.repository";
import { DrizzleOrganizerAccess } from "./infrastructure/drizzle-organizer-access";
import { DrizzleReportOutbox } from "./infrastructure/drizzle-report-outbox";
import { DrizzleReportReader } from "./infrastructure/drizzle-report.reader";
import { DrizzleStaffRepository } from "./infrastructure/drizzle-staff.repository";
import { ExcelJsSpreadsheetWriter } from "./infrastructure/exceljs-spreadsheet-writer";
import { LocalExportFiles } from "./infrastructure/local-export-files";
import { RedisReportCache } from "./infrastructure/redis-report-cache";
import { ResendReportMailer } from "./infrastructure/resend-report-mailer";

const guard = () => new OrganizerGuard(new DrizzleOrganizerAccess());

export function createOperationsServices(redis: Redis) {
  return {
    staff: new StaffService(
      guard(),
      new DrizzleStaffRepository(),
      new Argon2PasswordHasher(),
    ),
    reports: new ReportsService(
      guard(),
      new DrizzleReportReader(),
      new RedisReportCache(redis),
      new DrizzleExportRepository(),
      new LocalExportFiles(),
    ),
  };
}

/** Phần việc của tiến trình nền: không cần Redis hay HTTP. */
export function createReportJobs() {
  const reader = new DrizzleReportReader();
  const exports = new DrizzleExportRepository();
  return {
    refresh: () => reader.refresh(),
    exports: new ReportExportProcessor(
      guard(),
      reader,
      exports,
      new LocalExportFiles(),
      new ExcelJsSpreadsheetWriter(),
    ),
    notifications: new ReportNotificationProcessor(
      guard(),
      exports,
      new DrizzleReportOutbox(),
      new ResendReportMailer(),
    ),
  };
}
