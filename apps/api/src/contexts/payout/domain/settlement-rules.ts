import { createHash } from "node:crypto";
import { EventStatus, OrderStatus, PayoutStatus } from "@tickethub/shared";
import {
  calculatePayoutFromBps,
  DEFAULT_FEE_RATES_BPS,
  type FeeRatesBps,
} from "./payout-calculator";
import { payoutErrors } from "./payout.errors";
import type { PayoutAmounts } from "./payout.models";
import type { ReconciliationLedger } from "./reconciliation-model";

// Đổi số này khi quy tắc đối soát hoặc tính tiền đổi: báo cáo cũ hết hiệu lực.
const MATCHING_RULES_VERSION = 3;

export const NO_CLEAN_REPORT_HOLD_REASON =
  "Chưa có kết quả đối soát VNPay hợp lệ";
export const DISCREPANCY_HOLD_REASON = "Đối soát VNPay phát hiện sai lệch";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function ledgerHash(ledger: ReconciliationLedger): string {
  return sha256(
    JSON.stringify([
      MATCHING_RULES_VERSION,
      ledger.eventOrders,
      ledger.payments,
      ledger.eventRefunds,
    ]),
  );
}

const REFUNDED_WITHOUT_SALE: string[] = [
  OrderStatus.PAYMENT_EXPIRED_REFUND_PENDING,
  OrderStatus.REFUNDED,
];

/**
 * Số tiền quyết toán. Đơn thanh toán muộn không được cấp vé (chưa từng có
 * `paidAt`) không phải doanh thu: tiền thu, tiền hoàn và phí cổng của đơn đó
 * không tính cho Ban tổ chức.
 */
export function settlementAmounts(
  ledger: ReconciliationLedger,
  feeRates: FeeRatesBps = DEFAULT_FEE_RATES_BPS,
): PayoutAmounts {
  const neverSold = new Set(
    ledger.eventOrders
      .filter(
        (order) =>
          order.paidAt === null && REFUNDED_WITHOUT_SALE.includes(order.status),
      )
      .map((order) => order.id),
  );
  const total = (
    rows: { orderId: string; amount: string; status: string }[],
    status: string,
  ) =>
    rows
      .filter((row) => row.status === status && !neverSold.has(row.orderId))
      .reduce((sum, row) => sum + Number(row.amount), 0);
  const result = calculatePayoutFromBps(
    total(ledger.payments, "SUCCESS"),
    total(ledger.eventRefunds, "COMPLETED"),
    feeRates.platformFeeRateBps,
    feeRates.gatewayFeeRateBps,
  );
  // Các cột payout có kiểu NUMERIC(14,2).
  if (
    [result.grossRevenue, result.refundDeduction].some(
      (amount) => !Number.isSafeInteger(amount) || amount >= 1_000_000_000_000,
    )
  )
    throw payoutErrors.totalOutOfRange();
  return {
    grossRevenue: result.grossRevenue,
    refundDeduction: result.refundDeduction,
    platformFee: result.platformFee,
    gatewayFee: result.gatewayFee,
    platformFeeRateBps: result.platformFeeRateBps,
    gatewayFeeRateBps: result.gatewayFeeRateBps,
    netPayout: result.netPayout,
  };
}

export function assertEventEndable(
  event: { status: string; endTime: Date },
  now: Date,
): void {
  if (event.status !== EventStatus.PUBLISHED || event.endTime > now)
    throw payoutErrors.eventNotEligibleToEnd();
}

export function assertSettlementClosed(event: { status: string }): void {
  if (
    event.status !== EventStatus.ENDED &&
    event.status !== EventStatus.CANCELLED
  )
    throw payoutErrors.eventNotClosed();
}

/** Được chi khi báo cáo khớp đúng sổ hiện tại, không lệch, không phiếu mở. */
export function isReconciled(
  report: { ledgerHash: string; discrepancyCount: number } | null,
  currentLedgerHash: string,
  hasOpenCase: boolean,
): boolean {
  return (
    report?.ledgerHash === currentLedgerHash &&
    report.discrepancyCount === 0 &&
    !hasOpenCase
  );
}

/** Trạng thái sau khi tính lại: lệnh đang giữ chỉ được gỡ bằng thao tác gỡ giữ. */
export function generatedState(
  verified: boolean,
  existing: { status: string; holdReason: string | null } | null,
) {
  if (verified && existing?.status !== PayoutStatus.HOLD)
    return { status: PayoutStatus.PENDING, holdReason: null };
  return {
    status: PayoutStatus.HOLD,
    holdReason: existing?.holdReason ?? NO_CLEAN_REPORT_HOLD_REASON,
  };
}

export function sameAmounts(a: PayoutAmounts, b: PayoutAmounts): boolean {
  return (Object.keys(a) as (keyof PayoutAmounts)[]).every(
    (key) => a[key] === b[key],
  );
}
