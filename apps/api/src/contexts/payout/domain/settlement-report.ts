import type {
  AdminSettlementExportQuery,
  ReportQuery,
} from "./settlement-report-query";

export const MAX_SYNC_ROWS = 10_000;
export const MAX_EXPORT_ROWS = 100_000;
export const MAX_EXPORT_BYTES = 12 * 1024 * 1024;
export const EXPORT_QUEUE_LIMIT = 3;
export const EXPORT_ATTEMPTS = 3;

export function exportRetryDelaySeconds(previousAttempts: number): number {
  return 10 * 2 ** previousAttempts;
}

export interface SettlementReportRow extends Record<string, unknown> {
  groupKey: string;
  paidRevenue: string;
  refundedAmount: string;
  netRevenue: string;
  refreshedAt: string;
}

export interface SettlementExportJob {
  id: string;
  status: string;
  query: AdminSettlementExportQuery;
  createdAt: Date;
  expiresAt: Date | null;
  errorCode: string | null;
}

export type { AdminSettlementExportQuery, ReportQuery };

export const REPORT_COLUMNS = [
  "group_key",
  "paid_revenue",
  "refunded_amount",
  "net_revenue",
  "refreshed_at",
];

export const reportValues = (row: SettlementReportRow) => [
  row.groupKey,
  row.paidRevenue,
  row.refundedAmount,
  row.netRevenue,
  row.refreshedAt,
];

function csvCell(value: string): string {
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function toSettlementCsv(rows: SettlementReportRow[]): string {
  return (
    "﻿" +
    [
      REPORT_COLUMNS.join(","),
      ...rows.map((row) =>
        [
          csvCell(row.groupKey),
          row.paidRevenue,
          row.refundedAmount,
          row.netRevenue,
          csvCell(row.refreshedAt),
        ].join(","),
      ),
    ].join("\r\n") +
    "\r\n"
  );
}
