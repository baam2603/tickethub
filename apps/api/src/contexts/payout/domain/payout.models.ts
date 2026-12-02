import type {
  OrganizerPayoutQueryDto,
  PayoutFilterQueryDto,
  PayoutStatus,
  ReconciliationQueryDto,
} from "@tickethub/shared";

export type {
  OrganizerPayoutQueryDto,
  PayoutFilterQueryDto,
  ReconciliationQueryDto,
};

/** Lenh quyet toan cho mot su kien; so tien da o dang so. */
export interface Payout {
  id: string;
  organizerId: string;
  eventId: string;
  totalRevenue: number;
  platformFee: number;
  gatewayFee: number;
  platformFeeRateBps: number;
  gatewayFeeRateBps: number;
  refundDeduction: number;
  netPayout: number;
  status: PayoutStatus;
  holdReason: string | null;
  paidOutAt: Date | null;
  approvedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PayoutEventRef {
  id: string;
  organizerId: string;
  title: string;
}

export interface PayoutAmounts {
  grossRevenue: number;
  refundDeduction: number;
  platformFee: number;
  gatewayFee: number;
  platformFeeRateBps: number;
  gatewayFeeRateBps: number;
  netPayout: number;
}

export interface AuditMeta {
  ipAddress?: string | undefined;
  userAgent?: string | undefined;
}

export interface PageMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface Paged<T> {
  items: T[];
  meta: PageMeta;
}

/** Dong danh sach quyet toan (so tien la so thuc, giong API cong bo). */
export type PayoutListRow = Record<string, unknown> & { id: string };
