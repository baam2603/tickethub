import type { PayoutStatus, ReconciliationStatus } from "@tickethub/shared";

export interface SettlementPage<T> {
  items: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface ReconciliationRow {
  orderId: string | null;
  orderCode: string | null;
  eventId: string | null;
  eventTitle: string | null;
  orderAmount: number;
  paidAmount: number;
  refundedAmount: number;
  transactionRef: string | null;
  providerTxNumber: string | null;
  bankCode: string | null;
  payDate: string | null;
  reconciliationStatus: ReconciliationStatus;
}

export interface ReconciliationReport extends SettlementPage<ReconciliationRow> {
  summary: {
    totalTransactions: number;
    totalOrderAmount: number;
    totalPaidAmount: number;
    totalRefundedAmount: number;
    matchedCount: number;
    mismatchedCount: number;
  };
}

export interface PayoutRow {
  id: string;
  eventId: string;
  eventTitle: string;
  organizationName: string;
  totalRevenue: number;
  refundDeduction: number;
  platformFee: number;
  gatewayFee: number;
  platformFeeRateBps?: number;
  gatewayFeeRateBps?: number;
  netPayout: number;
  status: PayoutStatus;
  holdReason: string | null;
  paidOutAt: string | null;
}

export interface PlatformFeeSettingsView {
  id: string;
  defaultPlatformFeeRateBps: number;
  defaultGatewayFeeRateBps: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface OrganizerFeeOverrideRow {
  organizerId: string;
  organizationName: string;
  email: string;
  status: string;
  customPlatformFeeRateBps: number | null;
  customGatewayFeeRateBps: number | null;
  effectivePlatformFeeRateBps: number;
  effectiveGatewayFeeRateBps: number;
  updatedAt: string;
}

export interface EventFeeOverrideRow {
  eventId: string;
  title: string;
  organizationName: string;
  status: string;
  platformFeeRateBps: number;
  gatewayFeeRateBps: number;
  payoutStatus: string | null;
  updatedAt: string;
}

export interface FeeSettingsOverview {
  settings: PlatformFeeSettingsView;
  organizers: OrganizerFeeOverrideRow[];
  events: EventFeeOverrideRow[];
}
