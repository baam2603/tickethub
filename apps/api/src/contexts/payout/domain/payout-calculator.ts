import {
  DEFAULT_GATEWAY_FEE_RATE_BPS,
  DEFAULT_PLATFORM_FEE_RATE_BPS,
  type FeeRateSource,
} from "@tickethub/shared";

export interface PayoutCalculationResult {
  grossRevenue: number;
  refundDeduction: number;
  retainedRevenue: number;
  platformFee: number;
  gatewayFee: number;
  netPayout: number;
}

export interface FeeRatesBps {
  platformFeeRateBps: number;
  gatewayFeeRateBps: number;
}

export const DEFAULT_FEE_RATES_BPS: FeeRatesBps = {
  platformFeeRateBps: DEFAULT_PLATFORM_FEE_RATE_BPS,
  gatewayFeeRateBps: DEFAULT_GATEWAY_FEE_RATE_BPS,
};

export interface ResolvedFeeRates extends FeeRatesBps {
  source: FeeRateSource;
  defaultPlatformFeeRateBps: number;
  defaultGatewayFeeRateBps: number;
}

export function resolveEffectiveFeeRates(
  defaults: {
    defaultPlatformFeeRateBps?: number | null;
    defaultGatewayFeeRateBps?: number | null;
  } | null,
  organizerCustom: {
    customPlatformFeeRateBps?: number | null;
    customGatewayFeeRateBps?: number | null;
  } | null,
): ResolvedFeeRates {
  const defaultPlatformFeeRateBps =
    defaults?.defaultPlatformFeeRateBps ?? DEFAULT_PLATFORM_FEE_RATE_BPS;
  const defaultGatewayFeeRateBps =
    defaults?.defaultGatewayFeeRateBps ?? DEFAULT_GATEWAY_FEE_RATE_BPS;
  const hasCustomPlatform =
    typeof organizerCustom?.customPlatformFeeRateBps === "number";
  const hasCustomGateway =
    typeof organizerCustom?.customGatewayFeeRateBps === "number";

  return {
    platformFeeRateBps: hasCustomPlatform
      ? organizerCustom!.customPlatformFeeRateBps!
      : defaultPlatformFeeRateBps,
    gatewayFeeRateBps: hasCustomGateway
      ? organizerCustom!.customGatewayFeeRateBps!
      : defaultGatewayFeeRateBps,
    source:
      hasCustomPlatform || hasCustomGateway
        ? "ORGANIZER_CUSTOM"
        : "PLATFORM_DEFAULT",
    defaultPlatformFeeRateBps,
    defaultGatewayFeeRateBps,
  };
}

export function calculatePayoutFromBps(
  grossRevenue: number,
  refundDeduction: number,
  platformFeeRateBps = DEFAULT_PLATFORM_FEE_RATE_BPS,
  gatewayFeeRateBps = DEFAULT_GATEWAY_FEE_RATE_BPS,
): PayoutCalculationResult & FeeRatesBps {
  const safeGrossRevenue = Math.max(0, Math.round(grossRevenue));
  const safeRefundDeduction = Math.max(0, Math.round(refundDeduction));
  const retainedRevenue = Math.max(0, safeGrossRevenue - safeRefundDeduction);
  const platformFee = Math.round(
    (retainedRevenue * platformFeeRateBps) / 10_000,
  );
  const gatewayFee = Math.round(
    (safeGrossRevenue * gatewayFeeRateBps) / 10_000,
  );
  const netPayout = Math.max(0, retainedRevenue - platformFee - gatewayFee);

  return {
    grossRevenue: safeGrossRevenue,
    refundDeduction: safeRefundDeduction,
    retainedRevenue,
    platformFee,
    gatewayFee,
    netPayout,
    platformFeeRateBps,
    gatewayFeeRateBps,
  };
}

/**
 * Tinh toan phan bo tai chinh quyet toan cho Ban to chuc
 * @param grossRevenue Tong doanh thu cac don hang thanh cong (bao gom ca cac don sau nay bi hoan tien toan bo)
 * @param refundDeduction Tong so tien hoan ve da tra cho khach
 * @param platformFeeRate Ty le phi nen tang TicketHub (mac dinh 5%)
 * @param gatewayFeeRate Ty le phi cong thanh toan VNPay (mac dinh 1.5%)
 */
export function calculatePayout(
  grossRevenue: number,
  refundDeduction: number,
  platformFeeRate = 0.05,
  gatewayFeeRate = 0.015,
): PayoutCalculationResult {
  const safeGrossRevenue = Math.max(0, Math.round(grossRevenue));
  const safeRefundDeduction = Math.max(0, Math.round(refundDeduction));

  // Doanh thu thuc giu lai cua su kien sau khi tru tien hoan
  const retainedRevenue = Math.max(0, safeGrossRevenue - safeRefundDeduction);

  // Phi san tinh tren doanh thu thuc giu
  const platformFee = Math.round(retainedRevenue * platformFeeRate);

  // Phi cong thanh toan tinh tren tong so tien giao dich xu ly ban dau
  const gatewayFee = Math.round(safeGrossRevenue * gatewayFeeRate);

  // Thuc nhan ban to chuc (khong bao gio am)
  const netPayout = Math.max(0, retainedRevenue - platformFee - gatewayFee);

  return {
    grossRevenue: safeGrossRevenue,
    refundDeduction: safeRefundDeduction,
    retainedRevenue,
    platformFee,
    gatewayFee,
    netPayout,
  };
}
