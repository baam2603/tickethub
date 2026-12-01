import type { PromotionPlacement, PromotionStatus } from "@tickethub/shared";
import type { HotEventSignals } from "./hot-ranking";

export interface EventPromotionRecord {
  id: string;
  eventId: string;
  eventTitle: string;
  eventSlug: string;
  organizerId: string;
  placement: PromotionPlacement;
  durationDays: number;
  basePriceVnd: number;
  surgeMultiplierBps: number;
  dynamicFloorPerDayVnd: number;
  bidPerDayVnd: number;
  totalAmountVnd: number;
  pendingBoostBidPerDayVnd: number | null;
  pendingBoostAmountVnd: number | null;
  isPinnedTop: boolean;
  status: PromotionStatus;
  startsAt: Date;
  endsAt: Date;
  vnpayTxnRef: string;
  vnpayTransactionNo: string | null;
  quoteExpiresAt: Date;
  impressions: number;
  clicks: number;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SignedPromotionQuotePayload {
  eventId: string;
  organizerId: string;
  placement: PromotionPlacement;
  durationDays: 3 | 7 | 14;
  startsAt: string;
  endsAt: string;
  basePricePerDayVnd: number;
  surgeMultiplierBps: number;
  dynamicFloorPerDayVnd: number;
  pinTopPricePerDayVnd: number;
  canPinTop: boolean;
  quoteExpiresAt: string;
}

export interface EventHotSignalsRepository {
  getSignalsForEvents(
    eventIds: string[],
    now: Date,
  ): Promise<Record<string, HotEventSignals>>;
}

export type PromotionIpnOutcome =
  | "APPLY_SUCCESS"
  | "RECORD_FAILURE"
  | "ALREADY_PROCESSED"
  | "ORDER_NOT_FOUND"
  | "AMOUNT_MISMATCH";

export interface PromotionRepository {
  syncLifecycleStates(now: Date): Promise<void>;
  findOverlappingActiveOrScheduled(
    placement: PromotionPlacement,
    startsAt: Date,
    endsAt: Date,
  ): Promise<EventPromotionRecord[]>;
  countCityCompetingPublishedEvents(
    city: string,
    excludeEventId: string,
    now: Date,
  ): Promise<number>;
  createPending(input: {
    eventId: string;
    organizerId: string;
    placement: PromotionPlacement;
    durationDays: number;
    basePriceVnd: number;
    surgeMultiplierBps: number;
    dynamicFloorPerDayVnd: number;
    bidPerDayVnd: number;
    totalAmountVnd: number;
    isPinnedTop: boolean;
    startsAt: Date;
    endsAt: Date;
    vnpayTxnRef: string;
    quoteExpiresAt: Date;
  }): Promise<EventPromotionRecord>;
  findOwnedById(
    organizerId: string,
    promotionId: string,
  ): Promise<EventPromotionRecord | null>;
  findOwnedByTxnRef(
    organizerId: string,
    transactionRef: string,
  ): Promise<EventPromotionRecord | null>;
  findById(promotionId: string): Promise<EventPromotionRecord | null>;
  listByOrganizer(
    organizerId: string,
    eventId?: string,
  ): Promise<EventPromotionRecord[]>;
  stageBoostPayment(input: {
    promotionId: string;
    newBidPerDayVnd: number;
    deltaAmountVnd: number;
    vnpayTxnRef: string;
  }): Promise<EventPromotionRecord | null>;
  settleByTxnRef(input: {
    transactionRef: string;
    amountVnd: number;
    success: boolean;
    providerTransactionId: string | null;
    now: Date;
  }): Promise<PromotionIpnOutcome>;
  flushMetricsDeltas(
    deltas: readonly {
      promotionId: string;
      impressions: number;
      clicks: number;
    }[],
    now: Date,
  ): Promise<void>;
}

export interface PromotionMetricsStore {
  claimTrackWindow(
    promotionId: string,
    kind: "impression" | "click",
    fingerprint: string,
    ttlSeconds: number,
  ): Promise<boolean>;
  increment(promotionId: string, kind: "impression" | "click"): Promise<number>;
  drainDeltas(
    promotionIds: readonly string[],
  ): Promise<{ promotionId: string; impressions: number; clicks: number }[]>;
}

export interface PromotionPaymentGateway {
  createPaymentUrl(request: {
    amountVnd: number;
    transactionRef: string;
    orderInfo: string;
    ipAddress: string;
    createDate: Date;
    expireDate: Date;
  }): Promise<string>;
}

export interface QuoteSigner {
  sign(payload: SignedPromotionQuotePayload): string;
  verify(token: string): SignedPromotionQuotePayload | null;
}
