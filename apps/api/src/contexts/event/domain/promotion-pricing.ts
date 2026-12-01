import { PromotionPlacement } from "@tickethub/shared";

export const BASE_PRICE_PER_DAY_VND: Record<PromotionPlacement, number> = {
  [PromotionPlacement.SPOTLIGHT_HERO]: 180_000,
  [PromotionPlacement.HOMEPAGE_FEATURED]: 90_000,
};

export const MAX_SLOTS_PER_PLACEMENT: Record<PromotionPlacement, number> = {
  [PromotionPlacement.SPOTLIGHT_HERO]: 2,
  [PromotionPlacement.HOMEPAGE_FEATURED]: 2,
};

export const DURATION_DISCOUNT_FACTOR: Record<3 | 7 | 14, number> = {
  3: 1.0,
  7: 0.9,
  14: 0.8,
};

export const MAX_SURGE_MULTIPLIER = 2.2;
export const PIN_TOP_MULTIPLIER = 1.6;
export const MIN_BID_STEP_VND = 20_000;
export const QUOTE_TTL_MS = 15 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export function roundUpToTenThousand(amount: number): number {
  return Math.ceil(amount / 10_000) * 10_000;
}

/** Dem so ngay roi vao Thu 6, Thu 7 hoac Chu nhat theo gio Viet Nam (UTC+7). */
export function countWeekendDaysInWindow(
  startsAt: Date,
  durationDays: number,
): number {
  let count = 0;
  for (let i = 0; i < durationDays; i++) {
    const vnDate = new Date(startsAt.getTime() + i * DAY_MS + VN_OFFSET_MS);
    const day = vnDate.getUTCDay();
    if (day === 0 || day === 5 || day === 6) {
      count += 1;
    }
  }
  return count;
}

export interface DynamicQuoteInput {
  placement: PromotionPlacement;
  durationDays: 3 | 7 | 14;
  startsAt: Date;
  activeCompetitorBids: readonly number[];
  hasExistingPinnedTop: boolean;
  cityCompetingEventsCount: number;
}

export interface DynamicQuoteBreakdown {
  basePricePerDayVnd: number;
  durationDiscountFactor: number;
  scarcityFactor: number;
  weekendFactor: number;
  cityCompetitionFactor: number;
  surgeMultiplier: number;
  surgeMultiplierBps: number;
  dynamicFloorPerDayVnd: number;
  minBidStepVnd: number;
  pinTopPricePerDayVnd: number;
  canPinTop: boolean;
  activeSlotCount: number;
  maxSlotCount: number;
  lowestActiveBidPerDayVnd: number | null;
  highestActiveBidPerDayVnd: number | null;
  weekendDaysCount: number;
  cityCompetingEventsCount: number;
}

export function calculateDynamicPromotionQuote(
  input: DynamicQuoteInput,
): DynamicQuoteBreakdown {
  const basePricePerDayVnd = BASE_PRICE_PER_DAY_VND[input.placement];
  const durationDiscountFactor = DURATION_DISCOUNT_FACTOR[input.durationDays];
  const maxSlotCount = MAX_SLOTS_PER_PLACEMENT[input.placement];
  const activeSlotCount = input.activeCompetitorBids.length;

  const sortedBids = [...input.activeCompetitorBids].sort((a, b) => a - b);
  const lowestActiveBidPerDayVnd = sortedBids[0] ?? null;
  const highestActiveBidPerDayVnd = sortedBids.at(-1) ?? null;

  const scarcityFactor = activeSlotCount >= 1 ? 1.3 : 1.0;

  const weekendDaysCount = countWeekendDaysInWindow(
    input.startsAt,
    input.durationDays,
  );
  const weekendFactor =
    Math.round((1 + 0.2 * (weekendDaysCount / input.durationDays)) * 1000) /
    1000;

  let cityCompetitionFactor = 1.0;
  if (input.cityCompetingEventsCount >= 10) {
    cityCompetitionFactor = 1.15;
  } else if (input.cityCompetingEventsCount >= 5) {
    cityCompetitionFactor = 1.1;
  }

  const rawSurge = scarcityFactor * weekendFactor * cityCompetitionFactor;
  const surgeMultiplier =
    Math.round(Math.min(MAX_SURGE_MULTIPLIER, rawSurge) * 100) / 100;
  const surgeMultiplierBps = Math.round(surgeMultiplier * 10_000);

  const demandFloor = roundUpToTenThousand(
    basePricePerDayVnd * durationDiscountFactor * (surgeMultiplierBps / 10_000),
  );

  let dynamicFloorPerDayVnd = demandFloor;
  if (activeSlotCount >= maxSlotCount && lowestActiveBidPerDayVnd !== null) {
    const competitiveFloor = roundUpToTenThousand(
      Math.max(
        lowestActiveBidPerDayVnd * 1.15,
        lowestActiveBidPerDayVnd + 30_000,
      ),
    );
    dynamicFloorPerDayVnd = Math.max(demandFloor, competitiveFloor);
  }

  const pinTopPricePerDayVnd = roundUpToTenThousand(
    dynamicFloorPerDayVnd * PIN_TOP_MULTIPLIER,
  );

  return {
    basePricePerDayVnd,
    durationDiscountFactor,
    scarcityFactor,
    weekendFactor,
    cityCompetitionFactor,
    surgeMultiplier,
    surgeMultiplierBps,
    dynamicFloorPerDayVnd,
    minBidStepVnd: MIN_BID_STEP_VND,
    pinTopPricePerDayVnd,
    canPinTop: !input.hasExistingPinnedTop,
    activeSlotCount,
    maxSlotCount,
    lowestActiveBidPerDayVnd,
    highestActiveBidPerDayVnd,
    weekendDaysCount,
    cityCompetingEventsCount: input.cityCompetingEventsCount,
  };
}

export function computeCampaignTotalVnd(
  bidPerDayVnd: number,
  durationDays: number,
): number {
  return Math.round(bidPerDayVnd * durationDays);
}

export function calculateBoostDeltaVnd(input: {
  currentBidPerDayVnd: number;
  newBidPerDayVnd: number;
  startsAt: Date;
  endsAt: Date;
  now: Date;
}): { remainingDays: number; deltaAmountVnd: number } {
  const effectiveStart = Math.max(
    input.startsAt.getTime(),
    input.now.getTime(),
  );
  const remainingMs = Math.max(0, input.endsAt.getTime() - effectiveStart);
  const remainingDays = Math.max(1, Math.ceil(remainingMs / DAY_MS));
  const deltaPerDay = input.newBidPerDayVnd - input.currentBidPerDayVnd;
  return {
    remainingDays,
    deltaAmountVnd: Math.round(deltaPerDay * remainingDays),
  };
}

export function computePromotionMetrics(
  impressions: number,
  clicks: number,
  totalAmountVnd: number,
): { ctrPercent: number; effectiveCpcVnd: number | null } {
  const ctrPercent =
    impressions > 0 ? Math.round((clicks / impressions) * 10_000) / 100 : 0;
  const effectiveCpcVnd =
    clicks > 0 ? Math.round(totalAmountVnd / clicks) : null;
  return { ctrPercent, effectiveCpcVnd };
}

export function computeShareOfVoice(params: {
  campaignId: string;
  placement: PromotionPlacement;
  activePeers: readonly {
    id: string;
    bidPerDayVnd: number;
    isPinnedTop: boolean;
    createdAtMs: number;
  }[];
}): { currentRank: number | null; estimatedSharePercent: number } {
  const maxSlots = MAX_SLOTS_PER_PLACEMENT[params.placement];
  const sorted = [...params.activePeers].sort((a, b) => {
    if (a.isPinnedTop !== b.isPinnedTop) return a.isPinnedTop ? -1 : 1;
    if (b.bidPerDayVnd !== a.bidPerDayVnd) {
      return b.bidPerDayVnd - a.bidPerDayVnd;
    }
    return a.createdAtMs - b.createdAtMs;
  });

  const idx = sorted.findIndex((p) => p.id === params.campaignId);
  if (idx === -1) return { currentRank: null, estimatedSharePercent: 0 };
  const target = sorted[idx]!;
  const currentRank = idx + 1;

  if (sorted.length <= maxSlots) {
    return { currentRank, estimatedSharePercent: 100 };
  }
  if (target.isPinnedTop) {
    return { currentRank, estimatedSharePercent: 100 };
  }

  const pinnedCount = sorted.filter((p) => p.isPinnedTop).length;
  const openSlots = Math.max(0, maxSlots - pinnedCount);
  if (openSlots === 0) {
    return { currentRank, estimatedSharePercent: 0 };
  }

  const nonPinned = sorted.filter((p) => !p.isPinnedTop);
  const totalWeight = nonPinned.reduce(
    (sum, p) => sum + Math.pow(Math.max(1, p.bidPerDayVnd), 1.5),
    0,
  );
  if (totalWeight <= 0) {
    return { currentRank, estimatedSharePercent: 0 };
  }

  const selfWeight = Math.pow(Math.max(1, target.bidPerDayVnd), 1.5);
  const rawShare = (selfWeight / totalWeight) * openSlots * 100;
  return {
    currentRank,
    estimatedSharePercent: Math.min(100, Math.round(rawShare * 10) / 10),
  };
}
