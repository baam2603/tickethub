import type {
  AdminTransactionPage,
  AdminTransactionQuery,
  ReconciliationQueryDto,
} from "@tickethub/shared";
import type { ApprovalIntent } from "./approval-intent";
import type {
  Paged,
  Payout,
  PayoutAmounts,
  PayoutFilterQueryDto,
  PayoutListRow,
} from "./payout.models";
import type { ReconciliationItem } from "./reconciliation-items";
import type { ReconciliationLedger } from "./reconciliation-model";
import type {
  AdminSettlementExportQuery,
  ReportQuery,
  SettlementExportJob,
  SettlementReportRow,
} from "./settlement-report";

export interface SettlementEvent {
  id: string;
  organizerId: string;
  title: string;
  status: string;
  endTime: Date;
  platformFeeRateBps: number;
  gatewayFeeRateBps: number;
}

export interface ReconciliationRecord {
  sourceHash: string;
  ledgerHash: string;
  discrepancyCount: number;
  reconciledAt: Date;
}

export interface AuditEntry {
  actorId?: string;
  actorRole: "ADMIN" | "SYSTEM";
  action: string;
  targetType:
    "EVENT" | "PAYOUT" | "PLATFORM_FEE_SETTINGS" | "ORGANIZER_PROFILE";
  targetId: string;
  changes: Record<string, unknown>;
  ipAddress?: string | undefined;
  userAgent?: string | undefined;
}

export interface PayoutChange {
  amounts?: PayoutAmounts;
  status: Payout["status"];
  holdReason?: string | null;
  paidOutAt?: Date;
  approvedBy?: string;
}

/** Các thao tác trong một Database Transaction của luồng quyết toán. */
export interface SettlementTransaction {
  /** Khóa sự kiện (FOR NO KEY UPDATE) để mọi thao tác quyết toán xếp hàng. */
  lockEvent(eventId: string): Promise<SettlementEvent | null>;
  endEvent(eventId: string, now: Date): Promise<void>;
  lockActiveAdmin(adminId: string): Promise<boolean>;
  findPayout(payoutId: string): Promise<Payout | null>;
  lockPayout(payoutId: string): Promise<Payout | null>;
  lockPayoutByEvent(eventId: string): Promise<Payout | null>;
  /** Mỗi sự kiện một lệnh: tạo mới hoặc ghi đè số liệu. */
  upsertPayout(
    event: SettlementEvent,
    values: PayoutChange & { amounts: PayoutAmounts },
    now: Date,
  ): Promise<Payout>;
  updatePayout(
    payoutId: string,
    change: PayoutChange,
    now: Date,
  ): Promise<Payout>;
  holdPendingPayout(eventId: string, reason: string, now: Date): Promise<void>;
  /** Khóa các đơn của sự kiện rồi đọc sổ đơn, giao dịch và hoàn tiền. */
  readLedger(eventId: string): Promise<ReconciliationLedger>;
  findReport(eventId: string): Promise<ReconciliationRecord | null>;
  saveReport(
    eventId: string,
    record: ReconciliationRecord & { items: ReconciliationItem[] },
  ): Promise<void>;
  findCaseId(
    eventId: string,
    sourceHash: string,
    openedAt: Date,
  ): Promise<string | null>;
  openCase(
    eventId: string,
    sourceHash: string,
    discrepancies: ReconciliationItem[],
    openedAt: Date,
  ): Promise<string>;
  hasOpenCase(eventId: string): Promise<boolean>;
  closeOpenCases(
    eventId: string,
    adminId: string,
    resolution: string,
    now: Date,
  ): Promise<string[]>;
  audit(entry: AuditEntry): Promise<void>;
  /** Ghi yêu cầu duyệt lại nếu chưa có yêu cầu giống hệt đang chờ. */
  enqueueApproval(intent: ApprovalIntent): Promise<void>;
}

export interface ApprovalJob {
  id: string;
  payload: unknown;
  retryCount: number;
}

export interface ApprovalJobResult {
  status: "COMPLETED" | "PENDING" | "FAILED";
  attempts: number;
  errorCode: string | null;
}

export interface SettlementUnitOfWork {
  run<T>(work: (tx: SettlementTransaction) => Promise<T>): Promise<T>;
  /** true khi cơ sở dữ liệu xác nhận đã rollback; mất kết nối thì không. */
  isConfirmedRollback(error: unknown): boolean;
  /**
   * Giữ một tác vụ duyệt đến hạn. `savepoint` cho phép ghi kết quả thử lại sau
   * khi thao tác bên trong đã rollback; duyệt và trạng thái tác vụ cùng commit.
   */
  runApprovalJob<R>(
    handle: (
      job: ApprovalJob,
      savepoint: <T>(
        work: (tx: SettlementTransaction) => Promise<T>,
      ) => Promise<T>,
    ) => Promise<ApprovalJobResult & R>,
  ): Promise<(ApprovalJobResult & R & { jobId: string }) | null>;
}

export interface SettlementAlerts {
  approvalNeedsReview(fields: Record<string, string | number>): void;
}

export interface PayoutQueryPort {
  listTransactions(
    filter: AdminTransactionQuery,
  ): Promise<AdminTransactionPage>;
  isActiveAdmin(userId: string): Promise<boolean>;
  findOrganizerProfileId(userId: string): Promise<string | null>;
  listForAdmin(
    query: PayoutFilterQueryDto,
    page: number,
    limit: number,
  ): Promise<Paged<PayoutListRow>>;
  listForOrganizer(
    profileId: string,
    page: number,
    limit: number,
  ): Promise<Paged<PayoutListRow>>;
}

export interface ReconciliationReader {
  /** Kết quả đối soát đã lưu, lọc theo sự kiện và trạng thái. */
  read(query: ReconciliationQueryDto): Promise<{
    summary: Record<string, number>;
    items: ReconciliationItem[];
    total: number;
    report: Record<string, unknown> | null;
  }>;
  listCases(
    eventId: string,
    page: number,
    limit: number,
  ): Promise<Record<string, unknown>[]>;
  /** null khi phiếu không thuộc sự kiện. */
  listCaseItems(
    eventId: string,
    caseId: string,
    page: number,
    limit: number,
  ): Promise<ReconciliationItem[] | null>;
}

export interface SettlementReportReader {
  /** Đọc tối đa `limit` dòng; quá thời gian chờ đồng bộ thì báo cần xuất nền. */
  read(
    query: ReportQuery,
    options: { background: boolean; limit: number },
  ): Promise<SettlementReportRow[]>;
  refresh(): Promise<void>;
}

export interface SettlementExportRepository {
  create(
    adminId: string,
    query: AdminSettlementExportQuery,
    queueLimit: number,
  ): Promise<SettlementExportJob | "NOT_ADMIN" | "QUEUE_FULL">;
  list(
    adminId: string,
    page: number,
    limit: number,
  ): Promise<SettlementExportJob[]>;
  find(
    adminId: string,
    id: string,
  ): Promise<
    (SettlementExportJob & { content: Buffer | null; expired: boolean }) | null
  >;
  /** Nhận một tác vụ đến hạn; tác vụ hết lượt bị đánh dấu lỗi. */
  claim(maxAttempts: number): Promise<{
    id: string;
    query: AdminSettlementExportQuery;
    attempts: number;
    claim: string;
  } | null>;
  complete(job: { id: string; claim: string }, content: Buffer): Promise<void>;
  fail(
    job: { id: string; claim: string },
    state: { final: boolean; errorCode: string; delaySeconds: number },
  ): Promise<void>;
  cleanup(): Promise<void>;
}

export interface SpreadsheetWriter {
  xlsx(sheet: string, rows: string[][]): Promise<Buffer>;
}
