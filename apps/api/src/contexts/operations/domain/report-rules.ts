import type { FeeEstimateDto } from "@tickethub/shared";
import { operationsErrors } from "./operations.errors";
import type { ReportPeriod } from "./operations.schemas";
import type { ExportJob, ReportRow, ReportSnapshot } from "./report.models";

export const MAX_REPORT_ROWS = 10_000;
export const MAX_EXPORT_ROWS = 100_000;
export const EXPORT_QUEUE_LIMIT = 3;
export const MAX_DELIVERY_ATTEMPTS = 3;

export function retryDelayMs(attempt: number): number {
  return 2000 * 2 ** attempt;
}

export function reportCacheKey(
  organizerId: string,
  eventId: string,
  period: ReportPeriod,
): string {
  return `uc09:v4:${organizerId}:${eventId}:${period.fromDate ?? "all"}:${period.toDate ?? "all"}:${period.ticketTypeId ?? "all"}:${period.voucherCode ?? "all"}`;
}

function buildFeeEstimate(
  snapshot: ReportSnapshot,
  period: ReportPeriod,
): FeeEstimateDto | null {
  const isFiltered = Boolean(
    period.fromDate || period.ticketTypeId || period.voucherCode,
  );
  const { summary, payouts, eventFeeRates, latestPayout } = snapshot;
  if (isFiltered || !summary || !eventFeeRates) return null;

  if (payouts.length === 1) {
    const paid = payouts[0]!;
    return {
      status: "FINALIZED",
      platformFeeRateBps:
        latestPayout?.platformFeeRateBps ?? eventFeeRates.platformFeeRateBps,
      gatewayFeeRateBps:
        latestPayout?.gatewayFeeRateBps ?? eventFeeRates.gatewayFeeRateBps,
      platformFee: paid.platformFee,
      gatewayFee: paid.gatewayFee,
      netPayout: paid.netPayout,
      payoutStatus: "PAID_OUT",
    };
  }

  const paidRevenue = Math.max(
    0,
    Math.round(Number(summary.paid_revenue ?? 0)),
  );
  const refundedAmount = Math.max(
    0,
    Math.round(Number(summary.total_refunded_amount ?? 0)),
  );
  const retainedRevenue = Math.max(0, paidRevenue - refundedAmount);
  const platformFee = Math.round(
    (retainedRevenue * eventFeeRates.platformFeeRateBps) / 10_000,
  );
  const gatewayFee = Math.round(
    (paidRevenue * eventFeeRates.gatewayFeeRateBps) / 10_000,
  );
  const netPayout = Math.max(0, retainedRevenue - platformFee - gatewayFee);

  return {
    status: "ESTIMATED",
    platformFeeRateBps: eventFeeRates.platformFeeRateBps,
    gatewayFeeRateBps: eventFeeRates.gatewayFeeRateBps,
    platformFee: platformFee.toFixed(2),
    gatewayFee: gatewayFee.toFixed(2),
    netPayout: netPayout.toFixed(2),
    payoutStatus: latestPayout?.status ?? "NONE",
  };
}

/** Phí chỉ được công bố khi sự kiện có đúng một lệnh quyết toán đã chi. */
export function buildReport(
  snapshot: ReportSnapshot,
  period: ReportPeriod,
  maxRows: number,
) {
  const { summary, sales, payouts } = snapshot;
  if (sales.length > maxRows) throw operationsErrors.reportTooLarge(maxRows);
  const fees =
    payouts.length === 1
      ? { status: "FINALIZED", ...payouts[0]! }
      : {
          status: "NOT_CONFIGURED",
          platformFee: null,
          gatewayFee: null,
          netPayout: null,
        };
  const feeEstimate = buildFeeEstimate(snapshot, period);
  const sold = Number(summary?.total_sold_tickets);
  const cancelled = Number(summary?.total_cancelled_tickets);
  return {
    summary,
    sales,
    analytics: summary
      ? {
          cancellationPercentage:
            sold + cancelled === 0
              ? 0
              : Math.round((cancelled * 10000) / (sold + cancelled)) / 100,
          fees,
          feeEstimate,
        }
      : null,
    period: {
      fromDate: period.fromDate ?? null,
      toDate: period.toDate ?? null,
      ticketTypeId: period.ticketTypeId ?? null,
      voucherCode: period.voucherCode ?? null,
      timezone: "Asia/Ho_Chi_Minh",
      refundBasis: "COMPLETION_DATE",
      ticketBasis: "PAYMENT_DATE_CURRENT_STATUS",
    },
  };
}

export type Report = ReturnType<typeof buildReport> & {
  salesTooLarge?: boolean;
};

export function exportPeriod(job: ExportJob): ReportPeriod {
  return {
    ticketTypeId: job.ticketTypeId ?? undefined,
    voucherCode: job.voucherCode ?? undefined,
    fromDate: job.fromDate ?? undefined,
    toDate: job.toDate ?? undefined,
  };
}

export function exportRows(
  summary: ReportRow,
  sales: ReportRow[],
  job: ExportJob,
): unknown[][] {
  const filters = [
    job.fromDate ?? "",
    job.toDate ?? "",
    "Asia/Ho_Chi_Minh",
    "COMPLETION_DATE",
    job.ticketTypeId ?? "",
    job.voucherCode ?? "",
  ];
  return [
    [
      "record_type",
      "event_title",
      "ticket_type",
      "sale_date",
      "sold_tickets",
      "checked_in_tickets",
      "gross_revenue",
      "paid_revenue",
      "refunded_amount",
      "net_revenue",
      "refreshed_at",
      "from_date",
      "to_date",
      "timezone",
      "refund_basis",
      "ticket_type_id_filter",
      "voucher_code_filter",
    ],
    [
      "SUMMARY",
      summary.title,
      "",
      "",
      summary.total_sold_tickets,
      summary.total_checked_in_tickets,
      summary.gross_revenue,
      summary.paid_revenue,
      summary.total_refunded_amount,
      summary.net_revenue,
      summary.refreshed_at,
      ...filters,
    ],
    ...sales.map((row) => [
      "TICKET_TYPE_DAY",
      summary.title,
      row.ticket_type_name,
      row.sale_date,
      row.total_sold_tickets,
      row.total_checked_in_tickets,
      "",
      row.paid_revenue,
      "",
      "",
      row.refreshed_at,
      ...filters,
    ]),
  ];
}

/** Ô bắt đầu bằng ký tự công thức được thêm dấu nháy để bảng tính không chạy. */
function csvCell(value: unknown): string {
  const raw = String(value ?? "");
  const safe = /^\s*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function toCsv(rows: unknown[][]): string {
  return "﻿" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/** Link đến trang đã đăng nhập: không đưa token, đường dẫn tệp hay link công khai vào email. */
export function reportReadyEmail(job: ExportJob, webOrigin: string) {
  const link = new URL(`/organizer/events/${job.eventId}/stats`, webOrigin);
  link.searchParams.set("exportId", job.id);
  return {
    subject: "Báo cáo TicketHub đã sẵn sàng",
    text: `Báo cáo ${job.format.toUpperCase()} đã được tạo. Đăng nhập tài khoản BTC để tải tại: ${link.toString()}\nTệp hết hạn: ${job.expiresAt!.toISOString()}.`,
  };
}
