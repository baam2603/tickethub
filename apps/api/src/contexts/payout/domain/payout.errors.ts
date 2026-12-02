export type PayoutErrorKind =
  | "NOT_FOUND"
  | "CONFLICT"
  | "BAD_REQUEST"
  | "FORBIDDEN"
  | "GONE"
  | "UNPROCESSABLE"
  | "UNAVAILABLE";

/**
 * Loi nghiep vu cua context Payout. `structured` = true nghia la than phan hoi
 * dang { success, error }; nguoc lai la chuoi "CODE: mo ta" nhu hop dong cu.
 */
export class PayoutDomainError extends Error {
  constructor(
    readonly kind: PayoutErrorKind,
    readonly code: string,
    message: string,
    readonly structured = false,
  ) {
    super(message);
    this.name = "PayoutDomainError";
  }
}

const plain = (kind: PayoutErrorKind, code: string, text: string) =>
  new PayoutDomainError(kind, code, `${code}: ${text}`);
/** Phản hồi chỉ gồm mã lỗi. */
const bare = (kind: PayoutErrorKind, code: string) =>
  new PayoutDomainError(kind, code, code);

export const payoutErrors = {
  eventNotFound: () =>
    plain("NOT_FOUND", "EVENT_NOT_FOUND", "Không tìm thấy sự kiện"),
  payoutNotFound: () =>
    plain("NOT_FOUND", "PAYOUT_NOT_FOUND", "Không tìm thấy lệnh chi trả"),
  eventPayoutAlreadyPaid: () =>
    plain(
      "CONFLICT",
      "PAYOUT_ALREADY_PAID_OUT",
      "Lệnh chi trả cho sự kiện này đã được thanh toán hoàn tất",
    ),
  cannotRecalculatePaid: () =>
    plain(
      "CONFLICT",
      "PAYOUT_ALREADY_PAID_OUT",
      "Không thể tính lại lệnh chi trả đã thanh toán hoàn tất",
    ),
  cannotHoldPaid: () =>
    plain(
      "BAD_REQUEST",
      "CANNOT_HOLD_PAID_OUT",
      "Không thể tạm giữ lệnh chi trả đã hoàn tất",
    ),
  organizerNotFound: () =>
    new PayoutDomainError(
      "NOT_FOUND",
      "ORGANIZER_NOT_FOUND",
      "Không tìm thấy hồ sơ ban tổ chức",
      true,
    ),
  cannotChangeFeeRatesAfterPaidOut: () =>
    new PayoutDomainError(
      "CONFLICT",
      "PAYOUT_ALREADY_PAID_OUT",
      "Không thể thay đổi biểu phí cho sự kiện đã hoàn tất chi trả",
      true,
    ),
  organizerProfileRequired: () =>
    new PayoutDomainError(
      "FORBIDDEN",
      "ORGANIZER_PROFILE_REQUIRED",
      "Tài khoản chưa có hồ sơ ban tổ chức",
      true,
    ),
  eventNotEligibleToEnd: () => bare("CONFLICT", "EVENT_NOT_ELIGIBLE_TO_END"),
  eventNotClosed: () => bare("CONFLICT", "EVENT_NOT_CLOSED_FOR_SETTLEMENT"),
  totalOutOfRange: () => bare("CONFLICT", "PAYOUT_TOTAL_OUT_OF_RANGE"),
  cleanReconciliationRequired: () =>
    bare("CONFLICT", "CLEAN_CURRENT_RECONCILIATION_REQUIRED"),
  activeAdminRequired: () => bare("FORBIDDEN", "ACTIVE_ADMIN_REQUIRED"),
  onlyPendingApprovable: () =>
    bare("CONFLICT", "ONLY_PENDING_PAYOUT_CAN_BE_APPROVED"),
  amountsChanged: () => bare("CONFLICT", "PAYOUT_AMOUNTS_CHANGED_RECALCULATE"),
  approvalIntentStale: () => bare("CONFLICT", "PAYOUT_APPROVAL_INTENT_STALE"),
  onlyHeldReleasable: () =>
    bare("CONFLICT", "ONLY_HELD_PAYOUT_CAN_BE_RELEASED"),
  approvalQueued: () => bare("UNAVAILABLE", "PAYOUT_APPROVAL_QUEUED"),
  approvalRetryExhausted: () =>
    bare("UNAVAILABLE", "PAYOUT_APPROVAL_RETRY_EXHAUSTED"),
  investigationNotFound: () => bare("NOT_FOUND", "INVESTIGATION_NOT_FOUND"),
  adminNotFound: () => bare("NOT_FOUND", "ADMIN_NOT_FOUND"),
  exportQueueLimit: () => bare("CONFLICT", "EXPORT_QUEUE_LIMIT"),
  exportNotFound: () => bare("NOT_FOUND", "EXPORT_NOT_FOUND"),
  exportExpired: () => bare("GONE", "EXPORT_EXPIRED"),
  exportNotReady: () => bare("CONFLICT", "EXPORT_NOT_READY"),
  reportNeedsExport: () =>
    bare("UNPROCESSABLE", "REPORT_REQUIRES_BACKGROUND_EXPORT"),
  reportTooLarge: () =>
    bare("UNPROCESSABLE", "REPORT_TOO_LARGE_NARROW_FILTERS"),
  reportFileTooLarge: () => bare("UNPROCESSABLE", "REPORT_FILE_TOO_LARGE"),
  vnpayReportTooLarge: () => bare("BAD_REQUEST", "VNPAY_REPORT_TOO_LARGE"),
  invalidVnpayHeader: () => bare("BAD_REQUEST", "INVALID_VNPAY_REPORT_HEADER"),
  invalidVnpayRow: (line: number) =>
    plain("BAD_REQUEST", "INVALID_VNPAY_REPORT_ROW", String(line)),
  duplicateVnpayRow: (line: number) =>
    plain("BAD_REQUEST", "DUPLICATE_VNPAY_REPORT_ROW", String(line)),
};
