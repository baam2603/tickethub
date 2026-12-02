import { ApprovalRetryProcessor } from "./application/approval-retry.processor";
import { FeeConfigService } from "./application/fee-config.service";
import { PayoutCommands } from "./application/payout-commands.service";
import { PayoutQueries } from "./application/payout-queries.service";
import { ReconciliationCommands } from "./application/reconciliation-commands.service";
import { ReconciliationQueries } from "./application/reconciliation-queries.service";
import { SettlementExportProcessor } from "./application/settlement-export.processor";
import { SettlementReports } from "./application/settlement-reports.service";
import type { SettlementUnitOfWork } from "./domain/payout.ports";
import { DrizzleFeeConfigRepository } from "./infrastructure/drizzle-fee-config.repository";
import { DrizzlePayoutQuery } from "./infrastructure/drizzle-payout.query";
import { DrizzleReconciliationReader } from "./infrastructure/drizzle-reconciliation.reader";
import { DrizzleSettlementExportRepository } from "./infrastructure/drizzle-settlement-export.repository";
import { DrizzleSettlementReportReader } from "./infrastructure/drizzle-settlement-report.reader";
import { DrizzleSettlementUnitOfWork } from "./infrastructure/drizzle-settlement.unit-of-work";
import { ExcelJsSpreadsheetWriter } from "./infrastructure/exceljs-spreadsheet-writer";
import { MonitoringAlerts } from "./infrastructure/monitoring-alerts";

export function createPayoutServices(
  overrides: { uow?: SettlementUnitOfWork } = {},
) {
  const uow = overrides.uow ?? new DrizzleSettlementUnitOfWork();
  const alerts = new MonitoringAlerts();
  const reportReader = new DrizzleSettlementReportReader();
  const exports = new DrizzleSettlementExportRepository();
  const spreadsheets = new ExcelJsSpreadsheetWriter();
  const commands = new PayoutCommands(uow, alerts);
  const feeConfig = new FeeConfigService(new DrizzleFeeConfigRepository());
  return {
    commands,
    feeConfig,
    queries: new PayoutQueries(new DrizzlePayoutQuery()),
    reconciliations: new ReconciliationQueries(
      new DrizzleReconciliationReader(),
    ),
    reconciliationCommands: new ReconciliationCommands(uow),
    reports: new SettlementReports(reportReader, exports, spreadsheets),
    // Phần việc của tiến trình nền.
    approvalRetries: new ApprovalRetryProcessor(uow, commands, alerts),
    exportJobs: new SettlementExportProcessor(
      reportReader,
      exports,
      spreadsheets,
    ),
    refreshReports: () => reportReader.refresh(),
  };
}
