import type { ReportPeriod } from "./operations.schemas";

export type ExportFormat = "csv" | "xlsx";

export type ReportRow = Record<string, unknown>;

export interface PayoutFees {
  platformFee: string;
  gatewayFee: string;
  netPayout: string;
}

export interface EventFeeRatesSnapshot {
  platformFeeRateBps: number;
  gatewayFeeRateBps: number;
}

export interface LatestPayoutSnapshot {
  status: string;
  platformFee: string;
  gatewayFee: string;
  netPayout: string;
  platformFeeRateBps: number;
  gatewayFeeRateBps: number;
}

/** Dữ liệu thô đọc từ view trong một ảnh chụp nhất quán. */
export interface ReportSnapshot {
  summary: ReportRow | null;
  sales: ReportRow[];
  /** Lệnh quyết toán đã chi; chỉ đọc cho báo cáo toàn sự kiện. */
  payouts: PayoutFees[];
  eventFeeRates?: EventFeeRatesSnapshot | null;
  latestPayout?: LatestPayoutSnapshot | null;
}

export interface ExportJob {
  id: string;
  requestedBy: string;
  organizerId: string;
  eventId: string;
  format: string;
  ticketTypeId: string | null;
  voucherCode: string | null;
  fromDate: string | null;
  toDate: string | null;
  status: string;
  attemptId: string | null;
  fileName: string | null;
  retryCount: number;
  errorMessage: string | null;
  createdAt: Date;
  expiresAt: Date | null;
}

/** `expired` tính theo đồng hồ của cơ sở dữ liệu. */
export type StoredExportJob = ExportJob & { expired: boolean | null };

export interface NewExportJob {
  requestedBy: string;
  organizerId: string;
  eventId: string;
  format: ExportFormat;
  period: ReportPeriod;
}

export interface NotificationEvent {
  id: string;
  payload: unknown;
  retryCount: number;
  updatedAt: Date;
}

export interface ReportEmail {
  idempotencyKey: string;
  to: string;
  subject: string;
  text: string;
}
